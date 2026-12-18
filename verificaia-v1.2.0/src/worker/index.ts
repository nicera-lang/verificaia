/**
 * Worker de Cloudflare: sirve la web estática (public/) y la API /api/v1.
 * Errores en formato Problem Details (RFC 9457). Sin cookies ni datos personales.
 */
import { DemoLlm, LlmError, MistralLlm, type Llm } from "../core/llm";
import { assess, extract, PIPELINE_VERSION, type Deps } from "../core/pipeline";
import { POLICY_VERSION } from "../core/rules";
import { PROMPT_VERSIONS } from "../core/prompts";
import { ArticleRequest, AssessRequest, ExtractRequest, zodErrors } from "../core/schemas";
import { ArticleError, fetchArticle } from "../connectors/article";

/** Punto de inyección para pruebas: permite sustituir fetch sin red. */
let testFetch: typeof fetch | null = null;
export function setFetchForTests(f: typeof fetch | null): void {
  testFetch = f;
}
const fetchImplFor = (_env: Env): typeof fetch => testFetch ?? fetch;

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
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Límite de ráfagas por IP (binding de Cloudflare; opcional). */
  RATE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

/**
 * Límite de ráfagas por IP con el binding de Cloudflare. Si no está
 * configurado o falla, no bloquea (el límite diario y Turnstile siguen activos).
 */
export async function burstAllowed(env: Env, key: string): Promise<boolean> {
  if (!env.RATE_LIMITER) return true;
  try {
    return (await env.RATE_LIMITER.limit({ key })).success;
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

function json(body: unknown, status: number, correlationId: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...SECURITY_HEADERS, "x-correlation-id": correlationId, ...extra },
  });
}

function problem(status: number, code: string, title: string, correlationId: string, detail?: string, errors?: unknown, extra: Record<string, string> = {}): Response {
  return new Response(
    JSON.stringify({ type: `about:blank#${code}`, title, status, code, detail, errors, correlation_id: correlationId }),
    { status, headers: { ...SECURITY_HEADERS, "content-type": "application/problem+json; charset=utf-8", "x-correlation-id": correlationId, ...extra } },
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

function buildDeps(env: Env, request: Request): Deps {
  const userKey = request.headers.get("x-mistral-key")?.trim();
  const live = env.MODE === "live" || !!userKey;
  let llm: Llm;
  if (userKey) {
    llm = new MistralLlm({ apiKey: userKey, readerModel: env.LLM_MODEL_READER ?? "mistral-small-latest", judgeModel: env.LLM_MODEL_JUDGE ?? "mistral-large-latest" });
  } else if (env.MODE === "live" && env.MISTRAL_API_KEY) {
    llm = new MistralLlm({ apiKey: env.MISTRAL_API_KEY, readerModel: env.LLM_MODEL_READER ?? "mistral-small-latest", judgeModel: env.LLM_MODEL_JUDGE ?? "mistral-large-latest" });
  } else {
    llm = new DemoLlm();
  }
  return {
    llm,
    fetchImpl: fetchImplFor(env),
    mode: live && llm.name !== "demo" ? "live" : "demo",
    factcheckKey: env.FACTCHECK_API_KEY,
    ncbiKey: env.NCBI_API_KEY,
    contactEmail: env.CONTACT_EMAIL,
    maxClaims: Math.min(Number(env.MAX_CLAIMS ?? 8) || 8, 15),
  };
}

/**
 * Verificación anti-bots con Cloudflare Turnstile (gratuito, sin CAPTCHA visual
 * en la mayoría de casos). Solo se exige si TURNSTILE_SECRET_KEY está configurada.
 */
export async function verifyTurnstile(env: Env, token: string | undefined, ip: string | null): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY) return true;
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

async function readJson(request: Request, cid: string): Promise<unknown | Response> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) {
    return problem(415, "unsupported_media_type", "El cuerpo debe ser JSON", cid);
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return problem(413, "payload_too_large", "La petición es demasiado grande", cid, "Máximo 64 KB.");
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return problem(413, "payload_too_large", "La petición es demasiado grande", cid, "Máximo 64 KB.");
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

export async function handleApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const cid = correlationId(request);
  const started = Date.now();
  let response: Response;
  try {
    response = await route(request, env, url, cid);
  } catch (e) {
    const retryable = e instanceof LlmError && e.retryable;
    response = retryable
      ? problem(503, "temporarily_unavailable", "El servicio de IA está saturado", cid, "Vuelve a intentarlo en un minuto.", undefined, { "retry-after": "60" })
      : problem(500, "internal_error", "Error interno", cid);
  }
  // Registro mínimo: sin contenido, sin IP.
  console.log(JSON.stringify({ cid, path: url.pathname, status: response.status, ms: Date.now() - started }));
  return response;
}

async function route(request: Request, env: Env, url: URL, cid: string): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "");

  if (path === "/api/v1/health" && request.method === "GET") {
    return json(
      {
        status: "ok",
        mode: env.MODE === "live" && env.MISTRAL_API_KEY ? "live" : "demo",
        factcheck_configured: !!env.FACTCHECK_API_KEY,
        versions: { pipeline: PIPELINE_VERSION, policy: POLICY_VERSION, prompts: PROMPT_VERSIONS },
      },
      200,
      cid,
    );
  }

  if (path === "/api/v1/config" && request.method === "GET") {
    return json(
      {
        mode: env.MODE === "live" && env.MISTRAL_API_KEY ? "live" : "demo",
        turnstile_site_key: env.TURNSTILE_SITE_KEY || null,
        report_url: env.REPORT_URL || null,
        contact_email: env.CONTACT_EMAIL || null,
        factcheck_configured: !!env.FACTCHECK_API_KEY,
        daily_limit: Number(env.DAILY_LIMIT_PER_IP ?? 10) || 10,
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
    if (!allowRequest(ip, Number(env.DAILY_LIMIT_PER_IP ?? 10) || 10)) {
      return problem(429, "quota_exceeded", "Has alcanzado el límite diario de análisis", cid, "El servicio es gratuito y compartido. Vuelve mañana o usa tu propia clave.", undefined, { "retry-after": "3600" });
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
    return json(await extract(parsed.data, buildDeps(env, request)), 200, cid);
  }

  if (path === "/api/v1/articles/fetch") {
    if (request.method !== "POST") return problem(405, "method_not_allowed", "Método no permitido", cid, undefined, undefined, { allow: "POST" });
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await burstAllowed(env, `art:${ip}`))) {
      return problem(429, "too_many_requests", "Demasiadas noticias seguidas", cid, "Espera un minuto antes de volver a intentarlo.", undefined, { "retry-after": "60" });
    }
    if (!allowRequest(`art:${ip}`, 2 * (Number(env.DAILY_LIMIT_PER_IP ?? 10) || 10))) {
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
    return json(await assess(parsed.data, buildDeps(env, request)), 200, cid);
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
