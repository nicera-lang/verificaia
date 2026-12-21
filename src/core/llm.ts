/**
 * Adaptador de modelos de lenguaje. La lógica de negocio solo conoce esta
 * interfaz; el proveedor (Mistral) o el modo demostración son intercambiables.
 */
import { z } from "zod";
import {
  LlmExtraction,
  LlmHeadline,
  LlmPlausibility,
  LlmReading,
  LlmVerdict,
  type Claim,
  type Evidence,
} from "./schemas";
import { EXTRACT_SYSTEM, HEADLINE_SYSTEM, JUDGE_SYSTEM, PLAUSIBILITY_SYSTEM, QUERY_SYSTEM, READ_SYSTEM } from "./prompts";
import type { StatComparison } from "./statistics";
import { normalizeForMatch } from "./sanitize";

export interface EvidenceForJudge {
  evidence: Evidence;
  stat: StatComparison | null;
}

export interface Llm {
  readonly name: string;
  extractClaims(text: string, maxClaims: number, country: string): Promise<LlmExtraction>;
  /** Consulta en inglés para PubMed; null si el modelo no está disponible. */
  toEnglishQuery(claim: Claim): Promise<string | null>;
  readEvidence(claim: Claim, evidence: Evidence[]): Promise<LlmReading>;
  judge(claim: Claim, items: EvidenceForJudge[], context?: JudgeContext): Promise<z.infer<typeof LlmVerdict>>;
  /** Sentido común científico: ¿es compatible con el conocimiento básico? */
  assessPlausibility(claim: Claim): Promise<LlmPlausibility>;
  /** Compara el titular con el comienzo del texto de la noticia. */
  checkHeadline(headline: string, body: string): Promise<LlmHeadline>;
}

/** Contexto adicional para el juez: principio científico respaldado por artículos. */
export interface JudgeContext {
  principle?: { text: string; evidence_ids: string[] } | null;
}

/** Tipo de fallo de la IA, para responder con un mensaje claro y registrarlo sin contenido. */
export type LlmErrorKind = "auth" | "quota" | "upstream" | "bad_output" | "network";

export class LlmError extends Error {
  /** Detalle técnico sin contenido de la persona (p. ej., rutas de campos no válidos). */
  detail?: string;
  constructor(message: string, readonly retryable: boolean, readonly kind: LlmErrorKind = "upstream", readonly status?: number) {
    super(message);
  }
}

/**
 * Convierte la respuesta del modelo en texto JSON. Algunos modelos devuelven
 * el contenido como lista de fragmentos (p. ej., razonamiento + texto) o lo
 * envuelven en bloques de código; aquí se toleran esas variantes.
 */
export function contentToJsonText(content: unknown): string {
  let text = "";
  if (typeof content === "string") text = content;
  else if (Array.isArray(content)) {
    text = content
      .map((c) => {
        if (typeof c === "string") return c;
        if (c && typeof c === "object") {
          const o = c as { type?: string; text?: unknown };
          if (o.type && o.type !== "text") return "";
          return typeof o.text === "string" ? o.text : "";
        }
        return "";
      })
      .join("");
  } else if (content && typeof content === "object") text = JSON.stringify(content);
  text = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  if (!text.startsWith("{") && !text.startsWith("[")) {
    const a = text.indexOf("{");
    const b = text.lastIndexOf("}");
    if (a >= 0 && b > a) text = text.slice(a, b + 1);
  }
  return text;
}

/** Describe un error de validación sin incluir contenido: solo rutas y códigos. */
function describeIssues(e: z.ZodError): string {
  return e.issues.slice(0, 5).map((i) => `${i.path.join(".") || "(raíz)"}:${i.code}`).join(", ");
}

/* ------------------------------------------------------------------ */
/* Mistral                                                             */
/* ------------------------------------------------------------------ */

interface MistralOptions {
  apiKey: string;
  readerModel: string;
  judgeModel: string;
  fetchImpl?: typeof fetch;
  /** Solo para pruebas: espera entre reintentos por límite de peticiones. */
  retryDelayMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Respuesta en bruto de un proveedor de chat. */
interface RawChat {
  content: unknown;
  finish?: string;
}

/**
 * Base común: los prompts, la validación y los reintentos por formato son los
 * mismos para cualquier proveedor; cada proveedor solo implementa chat().
 */
abstract class JsonChatLlm implements Llm {
  abstract readonly name: string;
  protected abstract readonly readerModel: string;
  protected abstract readonly judgeModel: string;
  protected abstract chat(model: string, system: string, user: string): Promise<RawChat>;

  protected async callJson<S extends z.ZodTypeAny>(model: string, system: string, data: unknown, schema: S): Promise<z.output<S>> {
    let lastError = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const raw = await this.chat(model, system, JSON.stringify({ datos: data }));
      const text = contentToJsonText(raw.content);
      try {
        const parsed = schema.safeParse(JSON.parse(text));
        if (parsed.success) return parsed.data;
        lastError = `esquema: ${describeIssues(parsed.error)}`;
      } catch {
        lastError = `json: ${text ? "no se pudo leer" : "vacío"}${raw.finish === "length" ? " (respuesta cortada)" : ""}; tipo=${Array.isArray(raw.content) ? "lista" : typeof raw.content}`;
      }
    }
    const err = new LlmError("Salida del modelo no válida", false, "bad_output");
    err.detail = lastError.slice(0, 200);
    throw err;
  }

  extractClaims(text: string, maxClaims: number, country: string) {
    return this.callJson(
      this.readerModel,
      EXTRACT_SYSTEM.replace("{MAX}", String(maxClaims)),
      { texto: text, pais_por_defecto: country },
      LlmExtraction,
    );
  }

  async toEnglishQuery(claim: Claim): Promise<string | null> {
    const r = await this.callJson(this.readerModel, QUERY_SYSTEM, { afirmacion: claim.normalized_claim }, z.object({ query: z.string().min(3).max(200) }));
    return r.query;
  }

  readEvidence(claim: Claim, evidence: Evidence[]) {
    return this.callJson(
      this.readerModel,
      READ_SYSTEM,
      {
        afirmacion: claim.normalized_claim,
        evidencias: evidence.map((e) => ({
          id: e.id,
          tipo: e.kind === "scientific" ? "artículo científico" : "verificación publicada",
          fuente: e.source_name,
          titulo: e.title,
          tipos_de_publicacion: e.pub_types ?? null,
          fragment: e.fragment,
          conclusion: e.rating,
        })),
      },
      LlmReading,
    );
  }

  assessPlausibility(claim: Claim) {
    return this.callJson(this.readerModel, PLAUSIBILITY_SYSTEM, { afirmacion: claim.normalized_claim, texto_original: claim.claim_text }, LlmPlausibility);
  }

  checkHeadline(headline: string, body: string) {
    return this.callJson(this.readerModel, HEADLINE_SYSTEM, { titular: headline, texto: body.slice(0, 4_000) }, LlmHeadline);
  }

  judge(claim: Claim, items: EvidenceForJudge[], context?: JudgeContext) {
    return this.callJson(
      this.judgeModel,
      JUDGE_SYSTEM,
      {
        afirmacion: claim.normalized_claim,
        tipo: claim.claim_type,
        principio_cientifico: context?.principle
          ? { principio: context.principle.text, respaldado_por: context.principle.evidence_ids }
          : null,
        evidencias: items.map(({ evidence: e, stat }) => ({
          id: e.id,
          tipo: e.kind === "statistic" ? "dato estadístico oficial" : e.kind === "scientific" ? "artículo científico" : "verificación publicada",
          tipos_de_publicacion: e.pub_types ?? null,
          fuente: e.source_name,
          fecha: e.published_at,
          contenido: e.fragment,
          conclusion_del_verificador: e.rating,
          comparacion_numerica: stat?.explanation ?? null,
        })),
      },
      LlmVerdict,
    );
  }
}

export class MistralLlm extends JsonChatLlm {
  readonly name = "mistral";
  protected readonly readerModel: string;
  protected readonly judgeModel: string;
  constructor(private readonly opts: MistralOptions) {
    super();
    this.readerModel = opts.readerModel;
    this.judgeModel = opts.judgeModel;
  }

  protected async chat(model: string, system: string, user: string): Promise<RawChat> {
    const doFetch = this.opts.fetchImpl ?? fetch;
    for (let rateRetries = 0; ; rateRetries++) {
      let res: Response;
      try {
        res = await doFetch("https://api.mistral.ai/v1/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${this.opts.apiKey}` },
          body: JSON.stringify({
            model,
            temperature: 0,
            max_tokens: 4_000,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
          }),
        });
      } catch {
        throw new LlmError("No se pudo conectar con el modelo de lenguaje", true, "network");
      }
      if (res.status === 429) {
        // Límite por segundo del proveedor: se espera y se reintenta (máx. 2 veces).
        if (rateRetries < 2) {
          await sleep(this.opts.retryDelayMs ?? 1_500 * (rateRetries + 1));
          continue;
        }
        throw new LlmError("Límite del modelo de lenguaje alcanzado", true, "quota", 429);
      }
      if (res.status === 401 || res.status === 403) throw new LlmError("Clave del modelo de lenguaje no válida o sin permisos", false, "auth", res.status);
      if (!res.ok) throw new LlmError(`El modelo de lenguaje respondió ${res.status}`, res.status >= 500, "upstream", res.status);
      const body = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: unknown }; finish_reason?: string }[] };
      const choice = body.choices?.[0];
      return { content: choice?.message?.content, finish: choice?.finish_reason };
    }
  }
}

/** Interfaz mínima del binding de Workers AI (env.AI). */
export interface WorkersAiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

/**
 * Workers AI por su API REST (para usarlo fuera del Worker, p. ej. en la
 * evaluación desde GitHub Actions). Necesita el ID de cuenta y un token con
 * permisos «Workers AI - Read» y «Workers AI - Edit».
 */
export function workersAiRest(accountId: string, token: string, fetchImpl: typeof fetch = fetch): WorkersAiBinding {
  return {
    async run(model, inputs) {
      const res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(inputs),
      });
      const body = (await res.json().catch(() => ({}))) as { result?: unknown; success?: boolean; errors?: { message?: string }[] };
      if (!res.ok || body.success === false) throw new Error(`${res.status} ${body.errors?.map((e) => e.message).join("; ") ?? ""}`);
      return body.result;
    },
  };
}

/**
 * Workers AI de Cloudflare: se ejecuta en la misma red que la web, sin claves,
 * con una cuota diaria gratuita. Cloudflare declara que no entrena modelos con
 * el contenido procesado. Si se agota la cuota, falla con tipo "quota".
 */
/** Consumo de tokens acumulado (para la evaluación de modelos; no contiene textos). */
export interface UsageStats {
  calls: number;
  prompt_tokens: number;
  completion_tokens: number;
  /** Respuestas cortadas por longitud. */
  truncated: number;
}

/** Familias de modelos que razonan antes de responder: necesitan más margen de salida. */
const REASONING_MODELS = /glm-4\.7|gemma-4|gpt-oss|qwen3|qwq|deepseek-r1|kimi|nemotron/i;

/**
 * Lee la salida de Workers AI en sus dos formatos: el clásico ({ response })
 * y el compatible con OpenAI ({ choices: [{ message: { content } }] }) de los
 * modelos nuevos. Quita el razonamiento interno (<think>…</think>) si aparece.
 */
export function readWorkersAiOutput(out: unknown): { content: unknown; finish?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } } {
  const o = (out ?? {}) as {
    response?: unknown;
    choices?: { message?: { content?: unknown }; text?: unknown; finish_reason?: string }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  let content: unknown;
  let finish: string | undefined;
  if (o.response !== undefined && o.response !== null) content = o.response;
  else if (Array.isArray(o.choices) && o.choices.length) {
    const c = o.choices[0];
    content = c?.message?.content ?? c?.text ?? "";
    finish = c?.finish_reason;
  } else content = out;
  if (typeof content === "string") content = content.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*?<\/think>/i, "").trim();
  return { content, finish, usage: o.usage };
}

export class WorkersAiLlm extends JsonChatLlm {
  readonly name = "workers-ai";
  readonly usage: UsageStats = { calls: 0, prompt_tokens: 0, completion_tokens: 0, truncated: 0 };
  /** Pedir al modelo que no muestre su razonamiento (si el modelo lo admite). */
  private thinkingOff: boolean;
  constructor(private readonly ai: WorkersAiBinding, protected readonly readerModel: string, protected readonly judgeModel: string, opts: { thinkingOff?: boolean } = {}) {
    super();
    this.thinkingOff = opts.thinkingOff ?? true;
  }

  protected async chat(model: string, system: string, user: string): Promise<RawChat> {
    const reasoning = REASONING_MODELS.test(model);
    const inputs: Record<string, unknown> = {
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      max_tokens: reasoning ? 4_096 : 2_048,
      temperature: 0,
    };
    if (reasoning && this.thinkingOff) inputs.chat_template_kwargs = { enable_thinking: false };
    let out: unknown;
    try {
      out = await this.ai.run(model, inputs);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Si el modelo no admite la opción de razonamiento, se repite sin ella (una vez).
      if (inputs.chat_template_kwargs && /chat_template|enable_thinking|additional ?propert|unknown|invalid input/i.test(msg)) {
        this.thinkingOff = false;
        return this.chat(model, system, user);
      }
      if (/allocation|neuron|limit|quota|exceeded|capacity|429/i.test(msg)) throw new LlmError("Cuota diaria de IA agotada", true, "quota");
      const err = new LlmError("Error de Workers AI", true, "upstream");
      err.detail = msg.replace(/[^\w\s:.-]/g, "").slice(0, 120);
      throw err;
    }
    const r = readWorkersAiOutput(out);
    this.usage.calls++;
    this.usage.prompt_tokens += r.usage?.prompt_tokens ?? 0;
    this.usage.completion_tokens += r.usage?.completion_tokens ?? 0;
    if (r.finish === "length") this.usage.truncated++;
    return { content: r.content, finish: r.finish };
  }
}

/**
 * Usa el proveedor principal y, si falla por cuota, red o permisos, prueba el
 * de respaldo. Los errores de formato no se reintentan en el otro proveedor.
 */
export class FallbackLlm implements Llm {
  readonly name: string;
  constructor(private readonly primary: Llm, private readonly backup: Llm) {
    // Sin repeticiones: dos modelos de Workers AI siguen siendo «workers-ai».
    this.name = [...new Set(`${primary.name}+${backup.name}`.split("+"))].join("+");
  }
  private async run<T>(fn: (l: Llm) => Promise<T>): Promise<T> {
    try {
      return await fn(this.primary);
    } catch (e) {
      if (e instanceof LlmError && e.kind !== "bad_output") return fn(this.backup);
      throw e;
    }
  }
  extractClaims(text: string, maxClaims: number, country: string) { return this.run((l) => l.extractClaims(text, maxClaims, country)); }
  toEnglishQuery(claim: Claim) { return this.run((l) => l.toEnglishQuery(claim)); }
  readEvidence(claim: Claim, evidence: Evidence[]) { return this.run((l) => l.readEvidence(claim, evidence)); }
  judge(claim: Claim, items: EvidenceForJudge[], context?: JudgeContext) { return this.run((l) => l.judge(claim, items, context)); }
  assessPlausibility(claim: Claim) { return this.run((l) => l.assessPlausibility(claim)); }
  checkHeadline(headline: string, body: string) { return this.run((l) => l.checkHeadline(headline, body)); }
}

/* ------------------------------------------------------------------ */
/* Modo demostración: reglas simples, sin red, claramente señalado.    */
/* ------------------------------------------------------------------ */

const OPINION_CUES = ["creo que", "opino", "me parece", "vergüenza", "vergonzoso", "lo mejor", "lo peor", "es increíble", "debería", "deberían"];
const PREDICTION_CUES = ["será ", "serán ", "va a ", "van a ", "subirá", "bajará", "llegará", "en el futuro"];
const SATIRE_CUES = ["#sátira", "(sátira)", "el mundo today"];

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25);
}

function keywordOverlap(a: string, b: string): number {
  const words = (s: string) => new Set(normalizeForMatch(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3));
  const wa = words(a);
  const wb = words(b);
  if (wa.size === 0) return 0;
  let hit = 0;
  for (const w of wa) if (wb.has(w)) hit++;
  return hit / wa.size;
}

const FALSE_WORDS = ["falso", "bulo", "false", "engañoso", "incorrecto", "inexacto"];
const TRUE_WORDS = ["verdadero", "cierto", "true", "correcto"];

export class DemoLlm implements Llm {
  readonly name = "demo";

  /** En demostración no se consulta PubMed (requiere traducir con un modelo real). */
  async toEnglishQuery(): Promise<string | null> {
    return null;
  }

  async extractClaims(text: string, maxClaims: number): Promise<LlmExtraction> {
    const claims = splitSentences(text)
      .slice(0, maxClaims)
      .map((s) => {
        const lower = s.toLowerCase();
        const hasNumber = /\d/.test(s);
        const type = SATIRE_CUES.some((c) => lower.includes(c))
          ? "satire"
          : OPINION_CUES.some((c) => lower.includes(c))
            ? "opinion"
            : PREDICTION_CUES.some((c) => lower.includes(c))
              ? "prediction"
              : hasNumber
                ? "statistical"
                : "factual";
        const year = /\b((?:19|20)\d{2})\b/.exec(s)?.[1] ?? null;
        return {
          claim_text: s,
          normalized_claim: s.replace(/[.!?]+$/, ""),
          claim_type: type as LlmExtraction["claims"][number]["claim_type"],
          temporal_scope: year,
          geographic_scope: null,
          checkworthy: hasNumber ? 0.9 : 0.6,
        };
      });
    return { claims };
  }

  async readEvidence(claim: Claim, evidence: Evidence[]): Promise<LlmReading> {
    return {
      readings: evidence.map((e) => {
        const overlap = keywordOverlap(claim.normalized_claim, e.fragment);
        const same = overlap >= 0.6 ? "same" : overlap >= 0.3 ? "variant" : "different";
        const rating = (e.rating ?? "").toLowerCase();
        const stance =
          same === "different"
            ? "neutral"
            : FALSE_WORDS.some((w) => rating.includes(w))
              ? "contradicts"
              : TRUE_WORDS.some((w) => rating.includes(w))
                ? "supports"
                : "insufficient";
        return {
          evidence_id: e.id,
          same_claim: same,
          stance,
          quote: e.rating ? `Conclusión: ${e.rating}` : null,
          confidence: same === "different" ? 0.5 : 0.85,
        };
      }),
    };
  }

  /**
   * Demostración: reconoce unos pocos imposibles evidentes por palabras clave.
   * La versión real usa el modelo de lenguaje.
   */
  async assessPlausibility(claim: Claim): Promise<LlmPlausibility> {
    const t = claim.normalized_claim.toLowerCase();
    const base = { domains: [] as LlmPlausibility["domains"], contradictions: [] as string[], exceptions: [] as string[], alternative_explanations: [] as string[], limitations: "", satire_suspected: false, context_topic_es: "" };
    const human = /(persona|hombre|mujer|niñ[oa]|humano|ser humano|vecino|señor|señora)/.test(t);
    if (human && /(alas|le salieron alas|vol(ó|ar|ando) sin)/.test(t)) {
      return {
        ...base, category: "contradicts_established", domains: ["biologia", "fisica"],
        explanation: "La anatomía humana no tiene alas ni puede desarrollarlas, y nuestra musculatura y peso no permiten el vuelo activo.",
        principle: "Los seres humanos no tienen alas ni pueden desarrollarlas: la anatomía humana no permite el vuelo autónomo.",
        contradictions: ["Las alas de aves y murciélagos son extremidades anteriores modificadas; los humanos ya usan esas extremidades como brazos."],
        alternative_explanations: ["montaje fotográfico o de vídeo", "prótesis o disfraz", "traje aéreo (wingsuit) o parapente", "sátira"],
        limitations: "No se puede descartar que exista un vídeo o una foto manipulados que hayan originado la noticia.",
        query_en: "human anatomy wings flight impossibility vertebrate limb development", context_topic_es: "", confidence: 0.95,
      };
    }
    if (/(movimiento perpetuo|energía infinita)/.test(t)) {
      return { ...base, category: "contradicts_established", domains: ["fisica"], explanation: "Viola la conservación de la energía.", principle: "Ninguna máquina puede producir energía indefinidamente sin aporte externo (leyes de la termodinámica).", query_en: "perpetual motion thermodynamics impossibility", confidence: 0.95 };
    }
    if (/delf[ií]n/.test(t) && /\br[ií]o\b|guadiana|tajo|ebro|guadalquivir/.test(t)) {
      return {
        ...base, category: "extraordinary", domains: ["biologia", "geografia"],
        explanation: "No es habitual, pero hay especies de delfines de río y delfines marinos que remontan estuarios y tramos bajos de grandes ríos.",
        principle: "Algunos delfines toleran el agua dulce o salobre y pueden entrar en estuarios y ríos.",
        exceptions: ["Existen delfines de agua dulce en otros continentes.", "Los delfines marinos a veces entran en la desembocadura y el tramo bajo de los ríos."],
        alternative_explanations: ["confusión con otra especie", "foto de otro río o de otra fecha"],
        limitations: "Solo las fuentes pueden confirmar el avistamiento concreto, el lugar y la especie.",
        query_en: "dolphins estuary river freshwater incursion", context_topic_es: "delfín de río", confidence: 0.8,
      };
    }
    if (/llov(i[óo]|er|ido|ía)\s+(pescado|peces|ranas|animales)|lluvia de (peces|ranas|animales)/.test(t)) {
      return {
        ...base, category: "extraordinary", domains: ["climatologia", "biologia"],
        explanation: "Es un fenómeno raro, pero hay casos documentados: trombas marinas o tormentas pueden levantar peces pequeños y dejarlos caer lejos.",
        principle: "Las trombas marinas y las corrientes ascendentes de las tormentas pueden arrastrar animales pequeños.",
        exceptions: ["Trombas marinas o tormentas fuertes cerca de lagos, ríos o el mar."],
        alternative_explanations: ["peces arrastrados por una inundación", "aves que dejan caer presas", "foto antigua o de otro lugar", "broma"],
        limitations: "Solo testigos, imágenes verificadas y servicios meteorológicos pueden confirmar el caso concreto.",
        query_en: "waterspout animal rain fish falls", context_topic_es: "lluvia de animales", confidence: 0.75,
      };
    }
    return { ...base, category: "not_evaluable", explanation: "", principle: "", query_en: "", confidence: 0.5 };
  }

  async checkHeadline(headline: string, body: string): Promise<LlmHeadline> {
    const h = headline.toLowerCase();
    const sens = /(!|urgente|increíble|impactante|no te lo vas a creer|lo que no quieren)/.test(h);
    return {
      verdict: sens ? "exaggerated" : body.length > 200 ? "faithful" : "not_evaluable",
      explanation: sens ? "El titular usa un tono sensacionalista que el texto no justifica (demostración)." : "Demostración: comprobación simplificada sin IA.",
      exaggerations: [], omissions: [], body_quote: null,
    };
  }

  async judge(claim: Claim, items: EvidenceForJudge[], context?: JudgeContext) {
    if (context?.principle && context.principle.evidence_ids.length > 0) {
      return {
        label: "refuted" as const,
        rationale: `Contradice un principio científico establecido: ${context.principle.text}`,
        cited_evidence_ids: context.principle.evidence_ids,
        confidence: 0.85,
        what_would_change: "Pruebas científicas verificables y revisadas por pares de lo contrario.",
      };
    }
    const stats = items.filter((i) => i.stat && i.stat.verdict !== "not_comparable");
    const facts = items.filter((i) => i.evidence.kind === "factcheck" && i.evidence.rating);
    if (stats.length > 0) {
      const first = stats[0]!;
      const ok = first.stat!.verdict === "matches";
      return {
        label: ok ? ("supported" as const) : ("refuted" as const),
        rationale: first.stat!.explanation,
        cited_evidence_ids: [first.evidence.id],
        confidence: 0.9,
        what_would_change: "Una revisión del dato oficial o una definición distinta del indicador.",
      };
    }
    const relevant = facts.filter((f) => keywordOverlap(claim.normalized_claim, f.evidence.fragment) >= 0.3);
    if (relevant.length > 0) {
      const f = relevant[0]!;
      const rating = (f.evidence.rating ?? "").toLowerCase();
      const label = FALSE_WORDS.some((w) => rating.includes(w))
        ? ("refuted" as const)
        : TRUE_WORDS.some((w) => rating.includes(w))
          ? ("supported" as const)
          : ("insufficient" as const);
      return {
        label,
        rationale: `${f.evidence.source_name} ya verificó una afirmación parecida: «${f.evidence.rating}».`,
        cited_evidence_ids: [f.evidence.id],
        confidence: 0.8,
        what_would_change: "Que la afirmación analizada no sea la misma que la verificada.",
      };
    }
    return {
      label: "insufficient" as const,
      rationale: "No hay evidencias pertinentes para esta afirmación.",
      cited_evidence_ids: [],
      confidence: 0.5,
      what_would_change: "Una fuente oficial o una verificación previa sobre este tema.",
    };
  }
}
