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
    personal_data_ack: z.literal(true, {
      errorMap: () => ({ message: "Debes confirmar el aviso sobre datos personales" }),
    }),
    /** Token de Cloudflare Turnstile (obligatorio solo si el servidor lo tiene activado). */
    turnstile_token: z.string().max(4096).optional(),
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
  kind: z.enum(["factcheck", "statistic", "scientific"]),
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
  })
  .strict();
export type AssessRequest = z.infer<typeof AssessRequest>;

/* ---------- Salidas de los modelos de lenguaje ---------- */

export const LlmExtraction = z.object({
  claims: z
    .array(
      z.object({
        claim_text: z.string().min(5).max(600),
        normalized_claim: z.string().min(5).max(400),
        claim_type: z.enum(CLAIM_TYPES),
        temporal_scope: z.string().nullable().optional(),
        geographic_scope: z.string().nullable().optional(),
        checkworthy: z.number().min(0).max(1),
      }),
    )
    .max(40),
});
export type LlmExtraction = z.infer<typeof LlmExtraction>;

export const LlmReading = z.object({
  readings: z.array(
    z.object({
      evidence_id: z.string(),
      stance: z.enum(STANCES),
      quote: z.string().max(600).nullable(),
      same_claim: z.enum(["same", "variant", "different", "not_applicable"]).optional(),
      confidence: z.number().min(0).max(1),
    }),
  ),
});
export type LlmReading = z.infer<typeof LlmReading>;

export const LlmVerdict = z.object({
  label: z.enum(LABELS),
  rationale: z.string().max(1_200),
  cited_evidence_ids: z.array(z.string()).max(20),
  confidence: z.number().min(0).max(1),
  what_would_change: z.string().max(400),
});
export type LlmVerdict = z.infer<typeof LlmVerdict>;

export const ArticleRequest = z.object({ url: z.string().min(8).max(2048) }).strict();
export type ArticleRequest = z.infer<typeof ArticleRequest>;

/** Convierte errores de Zod en una lista legible para el formato Problem Details. */
export function zodErrors(error: z.ZodError): { field: string; message: string }[] {
  return error.issues.map((i) => ({ field: i.path.join(".") || "(cuerpo)", message: i.message }));
}
