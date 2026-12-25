import { USER_AGENT } from "../connectors/common";
/**
 * Worker de Cloudflare: sirve la web estática (public/) y la API /api/v1.
 * Errores en formato Problem Details (RFC 9457). Sin cookies ni datos personales.
 */
import { DemoLlm, FallbackLlm, LlmError, MistralLlm, WorkersAiLlm, type Llm, type WorkersAiBinding } from "../core/llm";
import { assess, extract, PIPELINE_VERSION, type Deps } from "../core/pipeline";
import { POLICY_VERSION } from "../core/rules";
import { PROMPT_VERSIONS } from "../core/prompts";
import { ArticleRequest, AssessRequest, ExtractRequest, zodErrors } from "../core/schemas";
import { ArticleError, fetchArticle } from "../connectors/article";
import { withPublicCache } from "./cache";
import { checkGlobalLimit, type LimitsNamespace } from "./limits";
import { recordMetric, type AnalyticsDataset } from "./metrics";

export { DailyLimits } from "./limits";

/** Punto de inyección para pruebas: permite sustituir fetch sin red. */
let testFetch: typeof fetch | null = null;
export function setFetchForTests(f: typeof fetch | null): void {
  testFetch = f;
}
const cachedFetch = withPublicCache((input, init) => fetch(input, init));
const fetchImplFor = (_env: Env): typeof fetch => testFetch ?? cachedFetch;

export interface Env {
  ASSETS: Fetcher;
  MODE?: string;
  MISTRAL_API_KEY?: string;
  FACTCHECK_API_KEY?: string;
  LLM_MODEL_READER?: string;
  LLM_MODEL_JUDGE?: string;
  MAX_CLAIMS?: string;
  DAILY_LIMIT_PER_IP?: string;
  NCBI_API_KEY?: string;
  CONTACT_EMAIL?: string;
  REPORT_URL?: string;
  /** Enlace al cuestionario de opinión (externo). Solo se publica si es https. */
  FEEDBACK_URL?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Límite de ráfagas por IP (binding de Cloudflare; opcional). */
  RATE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** Límite propio para /claims/assess (un análisis hace una llamada por afirmación). */
  ASSESS_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** Clave gratuita de OpenAlex para la búsqueda académica (opcional pero recomendada). */
  OPENALEX_API_KEY?: string;
  /** Workers AI (binding [ai] en wrangler.toml). */
  AI?: WorkersAiBinding;
  AI_MODEL_READER?: string;
  AI_MODEL_JUDGE?: string;
  /** Modelo de reserva de Workers AI si el principal falla o se retira. "none" lo desactiva. */
  AI_MODEL_FALLBACK?: string;
  /** Token para el diagnóstico de servicios (?check=…). Sin él, el diagnóstico está desactivado. */
  DIAG_TOKEN?: string;
  /** Contador diario común a todas las instancias (Durable Object; opcional). */
  LIMITS?: LimitsNamespace;
  /** Tope global de análisis al día para toda la herramienta. "0" o vacío: sin tope. */
  GLOBAL_DAILY_LIMIT?: string;
  /** Métricas agregadas sin contenido (Workers Analytics Engine; opcional). */
  METRICS?: AnalyticsDataset;
}

/**
 * Límite de ráfagas por IP con el binding de Cloudflare. Si no está
 * configurado o falla, no bloquea (el límite diario y Turnstile siguen activos).
 */
export async function burstAllowed(env: Env, key: string, limiter = env.RATE_LIMITER): Promise<boolean> {
  if (!limiter) return true;
  try {
    return (await limiter.limit({ key })).success;
  } catch {
    return true;
  }
}

const MAX_BODY_BYTES = 64 * 1024;

const SECURITY_HEADERS: Record<string, string> = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=63072000; includeSubDomains",
};

const AI_MARK = { "x-ai-generated": "true" };

function json(body: unknown, status: number, correlationId: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...SECURITY_HEADERS, "x-correlation-id": correlationId, ...extra },
  });
}

function problem(status: number, code: string, title: string, correlationId: string, detail?: string, errors?: unknown, extra: Record<string, string> = {}): Response {
  return new Response(
    JSON.stringify({ type: `about:blank#${code}`, title, status, code, detail, errors, correlation_id: correlationId }),
    { status, headers: { ...SECURITY_HEADERS, "content-type": "application/problem+json; charset=utf-8", "x-correlation-id": correlationId, "x-problem-code": code, ...extra } },
  );
}

/**
 * Límite diario por IP, en memoria y por instancia (aproximado).
 * Para un límite global se recomienda una regla de rate limiting de Cloudflare
 * delante del Worker (ver README).
 */
const counters = new Map<string, { day: string; count: number }>();
export function allowRequest(ip: string, limit: number, today = new Date().toISOString().slice(0, 10)): boolean {
  const entry = counters.get(ip);
  if (!entry || entry.day !== today) {
    counters.set(ip, { day: today, count: 1 });
    if (counters.size > 50_000) counters.clear();
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count++;
  return true;
}

const perIpLimit = (env: Env) => Number(env.DAILY_LIMIT_PER_IP ?? 10) || 10;

/**
 * Límite diario: primero el contador común (Durable Object); si no está
 * configurado o falla, el contador en memoria de esta instancia.
 */
export async function dailyAllowed(env: Env, ip: string, scope: "ext" | "art", perIp: number, global = 0): Promise<{ allowed: boolean; reason?: "per_ip" | "global" }> {
  const shared = await checkGlobalLimit(env.LIMITS, { ip, scope, perIp, global });
  if (shared) return shared;
  return { allowed: allowRequest(scope === "ext" ? ip : `${scope}:${ip}`, perIp), reason: "per_ip" };
}

const DEFAULT_AI_MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
/**
 * Reserva elegida con la comparación del 21/12/2026: 12/12 casos admisibles y
 * ningún error grave, igual que el principal, aunque más lento (24 s frente a
 * 8 s por caso) y algo más caro (50 frente a 31 neuronas por caso).
 */
const DEFAULT_AI_FALLBACK = "@cf/google/gemma-4-26b-a4b-it";

const mistralFor = (env: Env, apiKey: string) =>
  new MistralLlm({ apiKey, readerModel: env.LLM_MODEL_READER ?? "mistral-small-latest", judgeModel: env.LLM_MODEL_JUDGE ?? "mistral-large-latest", fetchImpl: fetchImplFor(env) });

/** IA del servidor: Workers AI (gratis, cuota diaria) y, si hay clave, Mistral como respaldo. */
function serverLlm(env: Env): Llm | null {
  if (env.MODE !== "live") return null;
  const primary = env.AI ? new WorkersAiLlm(env.AI, env.AI_MODEL_READER || DEFAULT_AI_MODEL, env.AI_MODEL_JUDGE || DEFAULT_AI_MODEL) : null;
  const fbModel = env.AI_MODEL_FALLBACK === "none" ? "" : env.AI_MODEL_FALLBACK || DEFAULT_AI_FALLBACK;
  const reserve = env.AI && fbModel && fbModel !== (env.AI_MODEL_READER || DEFAULT_AI_MODEL) ? new WorkersAiLlm(env.AI, fbModel, fbModel) : null;
  const mistral = env.MISTRAL_API_KEY ? mistralFor(env, env.MISTRAL_API_KEY) : null;
  // Orden: modelo principal → modelo de reserva de Workers AI → Mistral (si está configurado).
  const chain: Llm[] = [primary, reserve, mistral].filter((l): l is WorkersAiLlm | MistralLlm => l !== null);
  if (!chain.length) return null;
  return chain.reduceRight<Llm | null>((backup, current) => (backup ? new FallbackLlm(current, backup) : current), null);
}

function buildDeps(env: Env): Deps {
  // La opción de usar una clave propia de Mistral se retiró en la 2.8 (las claves
  // no deben viajar ni guardarse en el navegador); se ignora la cabecera antigua.
  const live = env.MODE === "live";
  const llm: Llm = serverLlm(env) ?? new DemoLlm();
  return {
    llm,
    fetchImpl: fetchImplFor(env),
    mode: live && llm.name !== "demo" ? "live" : "demo",
    factcheckKey: env.FACTCHECK_API_KEY,
    ncbiKey: env.NCBI_API_KEY,
    openalexKey: env.OPENALEX_API_KEY,
    contactEmail: env.CONTACT_EMAIL,
    maxClaims: Math.min(Number(env.MAX_CLAIMS ?? 8) || 8, 15),
  };
}

/**
 * Verificación anti-bots con Cloudflare Turnstile (gratuito, sin CAPTCHA visual
 * en la mayoría de casos). Solo se exige si TURNSTILE_SECRET_KEY está configurada.
 */
export async function verifyTurnstile(env: Env, token: string | undefined, ip: string | null): Promise<boolean> {
  // Solo se exige si están las dos claves (si falta la pública, nadie podría pasarla).
  if (!env.TURNSTILE_SECRET_KEY || !env.TURNSTILE_SITE_KEY) return true;
  if (!token) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET_KEY);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    const res = await fetchImplFor(env)("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const body = (await res.json()) as { success?: boolean };
    return body.success === true;
  } catch {
    return false;
  }
}

/** Lee el cuerpo como texto sin pasar de max bytes (no carga en memoria cuerpos enormes). */
async function readBounded(request: Request, max: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) { all.set(c, off); off += c.byteLength; }
  return new TextDecoder().decode(all);
}

async function readJson(request: Request, cid: string): Promise<unknown | Response> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) {
    return problem(415, "unsupported_media_type", "El cuerpo debe ser JSON", cid);
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return problem(413, "payload_too_large", "La petición es demasiado grande", cid, "Máximo 64 KB.");
  const raw = await readBounded(request, MAX_BODY_BYTES);
  if (raw === null) return problem(413, "payload_too_large", "La petición es demasiado grande", cid, "Máximo 64 KB.");
  try {
    return JSON.parse(raw);
  } catch {
    return problem(400, "invalid_request", "JSON mal formado", cid);
  }
}

function correlationId(request: Request): string {
  const given = request.headers.get("x-correlation-id") ?? "";
  return /^[0-9a-f-]{36}$/i.test(given) ? given : crypto.randomUUID();
}

/** Traduce un fallo a una respuesta clara para la persona (sin detalles internos). */
function errorResponse(e: unknown, cid: string): Response {
  if (e instanceof LlmError) {
    if (e.kind === "quota" || e.kind === "network" || (e.kind === "upstream" && e.retryable)) {
      return problem(503, "temporarily_unavailable", "El servicio de IA está saturado", cid, "Vuelve a intentarlo en un minuto.", undefined, { "retry-after": "60" });
    }
    if (e.kind === "auth") {
      return problem(502, "llm_unavailable", "La IA no está disponible", cid, "El servicio de IA ha rechazado la conexión. Avisa a la persona responsable de la herramienta.");
    }
    return problem(502, "llm_error", "La IA devolvió una respuesta que no se pudo usar", cid, "Vuelve a intentarlo; si se repite, repórtalo.");
  }
  return problem(500, "internal_error", "Error interno", cid, `Si se repite, repórtalo indicando este código: ${cid.slice(0, 8)}.`);
}

/**
 * Diagnóstico para la persona responsable: comprueba si las claves de los
 * servicios externos funcionan, sin gastar tokens ni enviar textos. Solo
 * devuelve códigos de estado.
 */
async function checkServices(env: Env): Promise<Record<string, unknown>> {
  const f = fetchImplFor(env);
  const probe = async (url: string, init?: RequestInit) => {
    try {
      const r = await f(url, { ...init, headers: { "user-agent": USER_AGENT, ...((init?.headers as Record<string, string>) ?? {}) }, signal: AbortSignal.timeout(8_000) });
      return { ok: r.ok, status: r.status };
    } catch {
      return { ok: false, status: 0 };
    }
  };
  return {
    mistral: env.MISTRAL_API_KEY
      ? await probe("https://api.mistral.ai/v1/models", { headers: { authorization: `Bearer ${env.MISTRAL_API_KEY}` } })
      : { ok: false, status: null, note: "sin clave" },
    openalex: await probe(`https://api.openalex.org/works?search=vertebrate%20flight&per_page=1&select=id${env.OPENALEX_API_KEY ? `&api_key=${encodeURIComponent(env.OPENALEX_API_KEY)}` : ""}`),
    europepmc: await probe("https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=vertebrate%20flight&format=json&pageSize=1"),
    gdelt: await probe("https://api.gdeltproject.org/api/v2/doc/doc?query=climate%20change&mode=artlist&maxrecords=1&format=json"),
    wikipedia: await probe("https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=delf%C3%ADn&srlimit=1&format=json"),
    factcheck: env.FACTCHECK_API_KEY
      ? await probe(`https://factchecktools.googleapis.com/v1alpha1/claims:search?languageCode=es&pageSize=1&query=vacunas&key=${encodeURIComponent(env.FACTCHECK_API_KEY)}`)
      : { ok: false, status: null, note: "sin clave" },
  };
}

/**
 * Prueba real y mínima de la IA con una frase fija (sin datos de nadie):
 * dice si la extracción y el juez funcionan y, si no, por qué.
 */
async function checkLlm(env: Env): Promise<Record<string, unknown>> {
  const llm = serverLlm(env);
  if (!llm) return { ok: false, note: "sin IA configurada" };
  const run = async (fn: () => Promise<unknown>) => {
    const t = Date.now();
    try {
      const r = await fn();
      return { ok: true, ms: Date.now() - t, ...(r && typeof r === "object" && "claims" in r ? { claims: (r as { claims: unknown[] }).claims.length } : {}) };
    } catch (e) {
      return e instanceof LlmError
        ? { ok: false, ms: Date.now() - t, kind: e.kind, status: e.status ?? null, detail: e.detail ?? null }
        : { ok: false, ms: Date.now() - t, kind: e instanceof Error ? e.name : "unknown" };
    }
  };
  const sentence = "La tasa de paro juvenil en España fue del 28,7 % en 2023 según Eurostat.";
  const claim = { id: "c1", claim_text: sentence, normalized_claim: sentence, claim_type: "statistical" as const, temporal_scope: "2023", geographic_scope: "ES", checkworthy: 0.9, span: [0, sentence.length] as [number, number] };
  return {
    provider: llm.name,
    extract: await run(() => llm.extractClaims(sentence, 3, "ES")),
    judge: await run(() => llm.judge(claim, [])),
  };
}

/** Comparación de cadenas en tiempo constante (evita adivinar el token por tiempos). */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Diagnóstico de servicios externos y de la IA. Gasta cuota de terceros, así que
 * solo funciona con el token DIAG_TOKEN (cabecera x-diag-token) y con límite por IP.
 */
async function diagnostics(env: Env, request: Request, url: URL): Promise<Record<string, unknown>> {
  const check = url.searchParams.get("check");
  if (check !== "services" && check !== "llm") return {};
  const given = request.headers.get("x-diag-token") ?? "";
  if (!env.DIAG_TOKEN || !safeEqual(given, env.DIAG_TOKEN)) return { diagnostics: "requiere token" };
  if (!(await burstAllowed(env, `diag:${request.headers.get("cf-connecting-ip") ?? "local"}`))) return { diagnostics: "límite alcanzado" };
  return check === "services" ? { services: await checkServices(env) } : { llm_check: await checkLlm(env) };
}

/** Resultado agregado de una respuesta para las métricas (sin contenido). */
const outcomes = new WeakMap<Response, { outcome?: string; count?: number; headlines?: number }>();
const outcomeOf = (r: Response) => outcomes.get(r) ?? {};
/** El enlace al cuestionario solo se publica si es una URL https válida. */
export function feedbackUrl(env: Pick<Env, "FEEDBACK_URL">): string | null {
  const raw = (env.FEEDBACK_URL ?? "").trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

const problemCode = (r: Response): string | null => (r.status >= 400 ? r.headers.get("x-problem-code") : null);

export async function handleApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const cid = correlationId(request);
  const started = Date.now();
  let response: Response;
  let errorKind: string | null = null;
  try {
    response = await route(request, env, url, cid);
  } catch (e) {
    response = errorResponse(e, cid);
    errorKind = e instanceof LlmError ? `llm_${e.kind}${e.status ? `_${e.status}` : ""}` : e instanceof Error ? e.name : "unknown";
  }
  const ms = Date.now() - started;
  // Registro mínimo: sin contenido, sin IP; solo el tipo de error si lo hubo.
  console.log(JSON.stringify({ cid, path: url.pathname, status: response.status, ms, ...(errorKind ? { error: errorKind } : {}) }));
  recordMetric(env.METRICS, { path: url.pathname, status: response.status, ms, error: errorKind ?? problemCode(response), mode: serverLlm(env) ? "live" : "demo", ...outcomeOf(response) });
  return response;
}

async function route(request: Request, env: Env, url: URL, cid: string): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "");

  if (path === "/api/v1/health" && request.method === "GET") {
    return json(
      {
        status: "ok",
        mode: serverLlm(env) ? "live" : "demo",
        factcheck_configured: !!env.FACTCHECK_API_KEY,
        turnstile_configured: !!env.TURNSTILE_SITE_KEY && !!env.TURNSTILE_SECRET_KEY,
        academic_configured: !!env.OPENALEX_API_KEY,
        versions: { pipeline: PIPELINE_VERSION, policy: POLICY_VERSION, prompts: PROMPT_VERSIONS },
        ...(await diagnostics(env, request, url)),
      },
      200,
      cid,
    );
  }

  if (path === "/api/v1/config" && request.method === "GET") {
    return json(
      {
        mode: serverLlm(env) ? "live" : "demo",
        turnstile_site_key: (env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY) || null,
        report_url: env.REPORT_URL || null,
        contact_email: env.CONTACT_EMAIL || null,
        feedback_url: feedbackUrl(env),
        factcheck_configured: !!env.FACTCHECK_API_KEY,
        daily_limit: perIpLimit(env),
      },
      200,
      cid,
      { "cache-control": "public, max-age=300" },
    );
  }

  if (path === "/api/v1/claims/extract") {
    if (request.method !== "POST") return problem(405, "method_not_allowed", "Método no permitido", cid, undefined, undefined, { allow: "POST" });
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await burstAllowed(env, `ext:${ip}`))) {
      return problem(429, "too_many_requests", "Demasiados análisis seguidos", cid, "Espera un minuto antes de volver a intentarlo.", undefined, { "retry-after": "60" });
    }
    const day = await dailyAllowed(env, ip, "ext", perIpLimit(env), Number(env.GLOBAL_DAILY_LIMIT ?? 0) || 0);
    if (!day.allowed) {
      return day.reason === "global"
        ? problem(429, "global_quota_exceeded", "La herramienta ha llegado a su límite de análisis de hoy", cid, "VER-ÍA es gratuita y tiene un número limitado de análisis al día para todo el mundo. Vuelve mañana.", undefined, { "retry-after": "3600" })
        : problem(429, "quota_exceeded", "Has alcanzado el límite diario de análisis", cid, "El servicio es gratuito y compartido. Vuelve mañana.", undefined, { "retry-after": "3600" });
    }
    const body = await readJson(request, cid);
    if (body instanceof Response) return body;
    const parsed = ExtractRequest.safeParse(body);
    if (parsed.success && !(await verifyTurnstile(env, parsed.data.turnstile_token, request.headers.get("cf-connecting-ip")))) {
      return problem(403, "bot_check_failed", "No se pudo comprobar que eres una persona", cid, "Recarga la página e inténtalo de nuevo.");
    }
    if (!parsed.success) {
      const tooLong = parsed.error.issues.some((i) => i.code === "too_big");
      return tooLong
        ? problem(413, "payload_too_large", "El texto supera el límite", cid, "Máximo 20.000 caracteres.", zodErrors(parsed.error))
        : problem(422, "validation_failed", "La petición no es válida", cid, undefined, zodErrors(parsed.error));
    }
    const ext = await extract(parsed.data, buildDeps(env));
    // Marca legible por máquinas de contenido generado con IA (Reglamento (UE) 2024/1689, art. 50).
    const res = json(ext, 200, cid, AI_MARK);
    outcomes.set(res, { outcome: ext.versions.llm.split(/[^A-Za-z0-9_.-]/)[0], count: ext.claims.length });
    return res;
  }

  if (path === "/api/v1/articles/fetch") {
    if (request.method !== "POST") return problem(405, "method_not_allowed", "Método no permitido", cid, undefined, undefined, { allow: "POST" });
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await burstAllowed(env, `art:${ip}`))) {
      return problem(429, "too_many_requests", "Demasiadas noticias seguidas", cid, "Espera un minuto antes de volver a intentarlo.", undefined, { "retry-after": "60" });
    }
    if (!(await dailyAllowed(env, ip, "art", 2 * perIpLimit(env))).allowed) {
      return problem(429, "quota_exceeded", "Has alcanzado el límite diario de enlaces", cid, "Vuelve mañana o pega el texto directamente.", undefined, { "retry-after": "3600" });
    }
    const body = await readJson(request, cid);
    if (body instanceof Response) return body;
    const parsed = ArticleRequest.safeParse(body);
    if (!parsed.success) return problem(422, "validation_failed", "La petición no es válida", cid, undefined, zodErrors(parsed.error));
    try {
      return json(await fetchArticle(parsed.data.url, fetchImplFor(env)), 200, cid);
    } catch (e) {
      if (e instanceof ArticleError) {
        const status = e.code === "too_large" ? 413 : 422;
        return problem(status, e.code, "No se pudo leer la página", cid, e.message);
      }
      return problem(502, "fetch_failed", "No se pudo leer la página", cid, "El sitio web no respondió a tiempo.");
    }
  }

  if (path === "/api/v1/claims/assess") {
    if (request.method !== "POST") return problem(405, "method_not_allowed", "Método no permitido", cid, undefined, undefined, { allow: "POST" });
    const body = await readJson(request, cid);
    if (body instanceof Response) return body;
    const parsed = AssessRequest.safeParse(body);
    if (!parsed.success) return problem(422, "validation_failed", "La petición no es válida", cid, undefined, zodErrors(parsed.error));
    // Cada comprobación usa la IA y fuentes externas: también se limita por IP.
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await burstAllowed(env, `ass:${ip}`, env.ASSESS_LIMITER))) {
      return problem(429, "too_many_requests", "Demasiadas comprobaciones seguidas", cid, "Espera un minuto antes de volver a intentarlo.", undefined, { "retry-after": "60" });
    }
    const as = await assess(parsed.data, buildDeps(env));
    const res = json(as, 200, cid, AI_MARK);
    outcomes.set(res, { outcome: `${as.final.verdict.key}${as.final.verdict.basis ? "" : ".sin_base"}`, count: as.evidence.length,
      headlines: as.evidence.filter((e) => e.kind === "factcheck" && e.fragment.startsWith("Titular de la verificación")).length });
    return res;
  }

  return problem(404, "not_found", "Recurso no encontrado", cid);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
