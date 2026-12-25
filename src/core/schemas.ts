/**
 * Contratos de datos de VerificaIA. Todo lo que entra por la API y todo lo
 * que devuelve un modelo de lenguaje se valida contra estos esquemas.
 */
import { z } from "zod";
import { CLAIM_TYPES, LABELS, STANCES } from "./states";

export const MAX_TEXT_CHARS = 20_000;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha en formato AAAA-MM-DD");
const country = z.string().regex(/^[A-Z]{2}$/, "Código de país ISO de dos letras");

/* ---------- Entradas de la API ---------- */

export const ExtractRequest = z
  .object({
    text: z.string().min(20, "El texto es demasiado corto").max(MAX_TEXT_CHARS, "El texto supera 20.000 caracteres"),
    country: country.default("ES"),
    reference_date: isoDate.optional(),
    personal_data_ack: z.literal(true, { error: "Debes confirmar el aviso sobre datos personales" }),
    /** Token de Cloudflare Turnstile (obligatorio solo si el servidor lo tiene activado). */
    turnstile_token: z.string().max(4096).optional(),
    /** Titular de la noticia, si se conoce, para comprobar si representa el contenido. */
    headline: z.string().max(400).optional(),
  })
  .strict();
export type ExtractRequest = z.infer<typeof ExtractRequest>;

export const Claim = z.object({
  id: z.string(),
  claim_text: z.string().max(600),
  normalized_claim: z.string().max(400),
  claim_type: z.enum(CLAIM_TYPES),
  temporal_scope: z.string().nullable(),
  geographic_scope: z.string().nullable(),
  checkworthy: z.number().min(0).max(1),
  span: z.tuple([z.number().int().min(0), z.number().int().min(0)]).nullable(),
});
export type Claim = z.infer<typeof Claim>;

export const StatisticData = z.object({
  provider: z.enum(["Eurostat", "INE"]),
  series_id: z.string(),
  series_label: z.string(),
  indicator: z.string(),
  unit: z.enum(["percent", "count"]),
  geo: z.string(),
  period: z.string(),
  value: z.number(),
  flags: z.string().nullable(),
  /** Periodo de comparación (variaciones y tendencias). */
  base_period: z.string().nullable(),
  base_value: z.number().nullable(),
  /** Últimos periodos de la serie, para dar contexto a la persona usuaria. */
  history: z.array(z.object({ period: z.string(), value: z.number() })).max(12),
  note: z.string().nullable(),
});
export type StatisticData = z.infer<typeof StatisticData>;

export const Evidence = z.object({
  id: z.string(),
  /**
   * factcheck: verificación publicada · statistic: estadística oficial ·
   * scientific: artículo académico · news: noticia de prensa (solo titular) ·
   * reference: obra de referencia (Wikipedia), solo como contexto.
   */
  kind: z.enum(["factcheck", "statistic", "scientific", "news", "reference"]),
  source_name: z.string().max(200),
  url: z.string().url(),
  title: z.string().max(400),
  published_at: z.string().nullable(),
  retrieved_at: z.string(),
  fragment: z.string().max(2_000),
  /** Conclusión literal del verificador (solo kind=factcheck). */
  rating: z.string().max(200).nullable(),
  data: StatisticData.nullable(),
  /** Tipos de publicación (solo kind=scientific): metaanálisis, ensayo, retractado… */
  pub_types: z.array(z.string()).max(20).optional(),
});
export type Evidence = z.infer<typeof Evidence>;

/**
 * Evaluación de una afirmación. El servidor recupera las evidencias por sí
 * mismo (el cliente no puede aportar evidencias propias).
 */
export const AssessRequest = z
  .object({
    claim: Claim,
    country: country.default("ES"),
    reference_date: isoDate.optional(),
    /** Fechas de la noticia analizada (si se leyó de un enlace). */
    context: z
      .object({ published_at: z.string().max(40).nullable().optional(), modified_at: z.string().max(40).nullable().optional() })
      .strict()
      .optional(),
    /**
     * Titulares de prensa (GDELT) consultados desde el navegador de la persona
     * (v2.12). Solo son evidencia indirecta: un titular nunca decide por sí solo.
     * null o ausente: el servidor hace su propia consulta.
     */
    news_hint: z
      .array(
        z
          .object({
            url: z.string().max(500).regex(/^https:\/\//),
            title: z.string().max(300),
            domain: z.string().max(100),
            seendate: z.string().max(20).optional(),
            sourcecountry: z.string().max(40).optional(),
          })
          .strict(),
      )
      .max(25)
      .nullable()
      .optional(),
  })
  .strict();
export type AssessRequest = z.infer<typeof AssessRequest>;

/* ---------- Salidas de los modelos de lenguaje ---------- */

/* Salidas de la IA: tolerantes con pequeñas desviaciones de formato (números
   como texto, textos demasiado largos, tipos en español) para no fallar por
   detalles; lo que no se puede interpretar se descarta o se recorta. */
const prob = z.preprocess((v) => {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : v;
  return typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n > 1 && n <= 100 ? n / 100 : n)) : 0.5;
}, z.number().min(0).max(1));
const clip = (max: number) => z.preprocess((v) => (v == null ? "" : String(v)).slice(0, max), z.string());
const clipOrNull = (max: number) => z.preprocess((v) => (v == null || v === "" ? null : String(v).slice(0, max)), z.string().nullable());
const norm = (v: unknown) => String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s-]+/g, "_");

const CLAIM_TYPE_SYNONYMS: Record<string, (typeof CLAIM_TYPES)[number]> = {
  hecho: "factual", factica: "factual", fact: "factual",
  estadistica: "statistical", estadistico: "statistical", numerica: "statistical", statistic: "statistical",
  causalidad: "causal",
  cita: "attributed_quote", cita_atribuida: "attributed_quote", quote: "attributed_quote",
  opinion: "opinion", valoracion: "opinion",
  prediccion: "prediction", pronostico: "prediction",
  satira: "satire", humor: "satire",
  no_verificable: "unverifiable", inverificable: "unverifiable",
};
const claimType = z.preprocess((v) => {
  const k = norm(v);
  if ((CLAIM_TYPES as readonly string[]).includes(k)) return k;
  // Desconocido → «factual»: se comprueba igual y las reglas se abstienen si no hay pruebas.
  return CLAIM_TYPE_SYNONYMS[k] ?? "factual";
}, z.enum(CLAIM_TYPES));

/** Acepta la lista sola o con otro nombre de campo («afirmaciones», «items»…). */
const wrap = (key: string, alt: string[]) => (v: unknown) => {
  if (Array.isArray(v)) return { [key]: v };
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o[key])) return o;
    for (const k of alt) if (Array.isArray(o[k])) return { ...o, [key]: o[k] };
    const firstArray = Object.values(o).find(Array.isArray);
    if (firstArray) return { ...o, [key]: firstArray };
  }
  return v;
};

export const LlmExtraction = z.preprocess(wrap("claims", ["afirmaciones", "items", "results", "resultados"]), z.object({
  claims: z
    .array(
      z.object({
        claim_text: clip(600).pipe(z.string().min(5)),
        normalized_claim: z.string().optional(),
        claim_type: claimType,
        temporal_scope: clipOrNull(100).optional(),
        geographic_scope: clipOrNull(100).optional(),
        checkworthy: prob.optional(),
      }).transform((c) => ({
        ...c,
        normalized_claim: (c.normalized_claim && c.normalized_claim.length >= 5 ? c.normalized_claim : c.claim_text).slice(0, 400),
        checkworthy: c.checkworthy ?? 0.5,
      })),
    )
    .transform((a) => a.slice(0, 40)),
}));
export type LlmExtraction = z.infer<typeof LlmExtraction>;

const stance = z.preprocess((v) => {
  const k = norm(v);
  const map: Record<string, string> = { apoya: "supports", respalda: "supports", confirma: "supports", contradice: "contradicts", desmiente: "contradicts", refuta: "contradicts", neutral: "neutral", neutra: "neutral", insuficiente: "insufficient" };
  return (STANCES as readonly string[]).includes(k) ? k : map[k] ?? "insufficient";
}, z.enum(STANCES));
const sameClaim = z.preprocess((v) => {
  const k = norm(v);
  return ["same", "variant", "different", "not_applicable"].includes(k) ? k : undefined;
}, z.enum(["same", "variant", "different", "not_applicable"]).optional());

export const LlmReading = z.preprocess(wrap("readings", ["lecturas", "evidencias", "items", "results"]), z.object({
  readings: z.array(
    z.object({
      evidence_id: z.preprocess((v) => String(v ?? ""), z.string()),
      stance,
      quote: clipOrNull(600).optional().transform((q) => q ?? null),
      same_claim: sameClaim,
      confidence: prob.optional().transform((c) => c ?? 0.5),
      /** Parte concreta de la afirmación a la que se refiere la evidencia (v2.6). */
      claim_part: clipOrNull(300).optional(),
    }),
  ),
}));
export type LlmReading = z.infer<typeof LlmReading>;

export const LlmVerdict = z.object({
  // Etiqueta desconocida → abstenerse («insufficient»): nunca se inventa un veredicto.
  label: z.preprocess((v) => ((LABELS as readonly string[]).includes(norm(v)) ? norm(v) : "insufficient"), z.enum(LABELS)),
  rationale: clip(1_200),
  cited_evidence_ids: z.preprocess((v) => (Array.isArray(v) ? v.map(String).slice(0, 20) : []), z.array(z.string())),
  confidence: prob.optional().transform((c) => c ?? 0.3),
  what_would_change: clip(400).optional().transform((w) => w ?? ""),
});
export type LlmVerdict = z.infer<typeof LlmVerdict>;

/**
 * Motor 1 · Sentido común y razonamiento científico. Seis categorías:
 * compatible · plausible_unproven · extraordinary · contradicts_established ·
 * logically_impossible · not_evaluable.
 */
export const PLAUSIBILITY = ["compatible", "plausible_unproven", "extraordinary", "contradicts_established", "logically_impossible", "not_evaluable"] as const;
export type PlausibilityCategory = (typeof PLAUSIBILITY)[number];
export const KNOWLEDGE_DOMAINS = ["biologia", "fisica", "geografia", "climatologia", "historia", "ciencia", "medicina", "logica", "matematicas"] as const;
const PLAUS_SYNONYMS: Record<string, PlausibilityCategory> = {
  // Versión anterior (plaus-v1) y sinónimos en español.
  impossible: "contradicts_established", very_unlikely: "extraordinary", plausible: "plausible_unproven", not_applicable: "not_evaluable",
  satire: "not_evaluable", imposible: "contradicts_established", muy_improbable: "extraordinary", improbable: "extraordinary",
  extraordinaria: "extraordinary", compatible: "compatible", plausible_no_demostrada: "plausible_unproven", posible: "plausible_unproven",
  contradictoria: "contradicts_established", contradice: "contradicts_established", logicamente_imposible: "logically_impossible",
  no_evaluable: "not_evaluable", no_aplica: "not_evaluable",
};
const strList = (max: number, each: number) =>
  z.preprocess((v) => (Array.isArray(v) ? v : typeof v === "string" && v.trim() ? [v] : []).map((x) => String(x ?? "").slice(0, each)).filter(Boolean).slice(0, max), z.array(z.string()));
export const LlmPlausibility = z.object({
  category: z.preprocess((v) => {
    const k = norm(v);
    return (PLAUSIBILITY as readonly string[]).includes(k) ? k : PLAUS_SYNONYMS[k] ?? "not_evaluable";
  }, z.enum(PLAUSIBILITY)),
  domains: z.preprocess((v) => (Array.isArray(v) ? v.map((x) => norm(x)).filter((x) => (KNOWLEDGE_DOMAINS as readonly string[]).includes(x)).slice(0, 4) : []), z.array(z.enum(KNOWLEDGE_DOMAINS))),
  explanation: clip(700).optional().transform((x) => x ?? ""),
  principle: clip(300).optional().transform((x) => x ?? ""),
  contradictions: strList(5, 300),
  exceptions: strList(5, 300),
  alternative_explanations: strList(6, 200),
  limitations: clip(400).optional().transform((x) => x ?? ""),
  satire_suspected: z.preprocess((v) => v === true || v === "true", z.boolean()),
  query_en: clip(200).optional().transform((x) => x ?? ""),
  context_topic_es: clip(120).optional().transform((x) => x ?? ""),
  confidence: prob.optional().transform((c) => c ?? 0.5),
});
export type LlmPlausibility = z.infer<typeof LlmPlausibility>;

/** Comprobación de titular frente al cuerpo de la noticia. */
export const HEADLINE_VERDICTS = ["faithful", "exaggerated", "misleading", "contradicts_body", "not_evaluable"] as const;
export const LlmHeadline = z.object({
  verdict: z.preprocess((v) => {
    const k = norm(v);
    const map: Record<string, string> = { fiel: "faithful", exagerado: "exaggerated", enganoso: "misleading", contradice: "contradicts_body", no_evaluable: "not_evaluable" };
    return (HEADLINE_VERDICTS as readonly string[]).includes(k) ? k : map[k] ?? "not_evaluable";
  }, z.enum(HEADLINE_VERDICTS)),
  explanation: clip(600).optional().transform((x) => x ?? ""),
  exaggerations: strList(5, 250),
  omissions: strList(5, 250),
  body_quote: clipOrNull(400).optional().transform((x) => x ?? null),
});
export type LlmHeadline = z.infer<typeof LlmHeadline>;

export const ArticleRequest = z.object({ url: z.string().min(8).max(2048) }).strict();
export type ArticleRequest = z.infer<typeof ArticleRequest>;

/** Convierte errores de Zod en una lista legible para el formato Problem Details. */
export function zodErrors(error: z.ZodError): { field: string; message: string }[] {
  return error.issues.map((i) => ({ field: i.path.join(".") || "(cuerpo)", message: i.message }));
}
