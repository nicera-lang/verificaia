/**
 * Doble verificación (Iteración 3): combina el juez de reglas (A) y el juez
 * LLM (B), que trabajan por separado. Solo hay resultado firme si coinciden.
 */
import type { Evidence, LlmVerdict } from "./schemas";
import { areOpposite, morePrudent, type Confidence, type Label } from "./states";
import type { ReadEvidence, RulesResult } from "./rules";
import { usableAsProof } from "./reliability";

const NON_FACTUAL: Label[] = ["satire", "opinion", "prediction", "unverifiable"];

export type Agreement =
  | "coinciden"
  | "discrepan_grado"
  | "discrepan_sentido"
  | "solo_reglas"
  | "tipo_no_factual";

export interface LlmJudgeOutcome {
  label: Label | null;
  rationale: string;
  cited_evidence_ids: string[];
  confidence: number;
  what_would_change: string;
  abstained: boolean;
  dropped_citations: string[];
}

/**
 * Aplica los límites que el LLM no puede saltarse y descarta citas a
 * evidencias inexistentes.
 */
export function sanitizeLlmVerdict(
  verdict: LlmVerdict | null,
  evidence: Evidence[],
  readings: ReadEvidence[],
  rules: RulesResult,
): LlmJudgeOutcome {
  if (!verdict) {
    return { label: null, rationale: "", cited_evidence_ids: [], confidence: 0, what_would_change: "", abstained: true, dropped_citations: [] };
  }
  const ids = new Set(evidence.map((e) => e.id));
  const valid = verdict.cited_evidence_ids.filter((id) => ids.has(id));
  const dropped = verdict.cited_evidence_ids.filter((id) => !ids.has(id));
  let label: Label | null = verdict.label;
  let abstained = false;

  // El tipo de afirmación lo fija el juez de reglas: el LLM no convierte
  // opiniones, sátira o predicciones en hechos.
  if (NON_FACTUAL.includes(rules.label)) label = rules.label;

  // No puede refutar ni confirmar sin una evidencia citada que vaya en ese sentido.
  if (label === "refuted" || label === "supported" || label === "misleading" || label === "outdated" || label === "disputed") {
    const needed = label === "refuted" ? "contradicts" : label === "supported" ? "supports" : null;
    // Las fuentes dudosas no sirven para respaldar el veredicto de la IA.
    const citedReadings = readings.filter((r) => valid.includes(r.evidence.id) && usableAsProof(r.evidence) && !r.mismatch?.length && r.design_fit?.fit !== false);
    const backed = needed ? citedReadings.some((r) => r.stance === needed) : citedReadings.length > 0;
    if (!backed) {
      abstained = true;
      label = null;
    }
  }
  return {
    label,
    rationale: verdict.rationale,
    cited_evidence_ids: valid,
    confidence: verdict.confidence,
    what_would_change: verdict.what_would_change,
    abstained,
    dropped_citations: dropped,
  };
}

export interface FinalAssessment {
  label: Label;
  provisional: boolean;
  agreement: Agreement;
  confidence: Confidence;
  confidence_note: string;
  /** Resultado no firme que se apoya en fuentes dudosas (se muestra «fuente dudosa»). */
  doubtful?: boolean;
  doubtful_sources?: string[];
}

export function combine(rules: RulesResult, llm: LlmJudgeOutcome, readings: ReadEvidence[]): FinalAssessment {
  const hasPrimaryStat = readings.some((r) => r.evidence.kind === "statistic" && r.stat && r.stat.verdict !== "not_comparable");
  const note = "Confianza orientativa: aún no está calibrada con datos etiquetados por verificadores.";

  if (NON_FACTUAL.includes(rules.label)) {
    return { label: rules.label, provisional: false, agreement: "tipo_no_factual", confidence: "media", confidence_note: note };
  }

  if (llm.abstained || llm.label === null) {
    // Sin segunda verificación: el resultado de reglas se muestra como provisional,
    // salvo que la comprobación estadística sea concluyente.
    return {
      label: rules.label,
      provisional: !hasPrimaryStat,
      agreement: "solo_reglas",
      confidence: hasPrimaryStat ? "media" : "baja",
      confidence_note: note,
    };
  }

  if (llm.label === rules.label) {
    const strongPair = hasPrimaryStat || llm.confidence >= 0.85;
    return {
      label: rules.label,
      provisional: !strongPair || rules.label === "insufficient",
      agreement: "coinciden",
      confidence: hasPrimaryStat ? "alta" : llm.confidence >= 0.85 ? "media" : "baja",
      confidence_note: note,
    };
  }

  // La comprobación estadística prevalece en la parte numérica.
  if (hasPrimaryStat && (rules.label === "supported" || rules.label === "refuted" || rules.label === "outdated")) {
    return { label: rules.label, provisional: true, agreement: "discrepan_grado", confidence: "media", confidence_note: note };
  }
  // Una verificación publicada sobre la MISMA afirmación, con conclusión inequívoca,
  // prevalece sobre la opinión del segundo juez (v2.5).
  const fcDecided = readings.some((r) => r.decided_by === "conclusion_verificador" && r.evidence.kind === "factcheck"
    && ((rules.label === "refuted" || rules.label === "misleading") ? r.stance === "contradicts" : rules.label === "supported" && r.stance === "supports"));
  // Conocimiento documentado con cita literal (regla 15): si el segundo juez solo se
  // abstiene, prevalece de forma provisional; si dice lo contrario, queda en disputa.
  const refDecided = rules.rule === 15 && (llm.label === "insufficient" || llm.label === "unproven");
  if (fcDecided || refDecided) {
    return { label: rules.label, provisional: true, agreement: "discrepan_grado", confidence: "media", confidence_note: note };
  }

  if (areOpposite(rules.label, llm.label)) {
    return { label: "disputed", provisional: true, agreement: "discrepan_sentido", confidence: "baja", confidence_note: note };
  }

  return {
    label: morePrudent(rules.label, llm.label),
    provisional: true,
    agreement: "discrepan_grado",
    confidence: "baja",
    confidence_note: note,
  };
}

export const AGREEMENT_TEXT: Record<Agreement, string> = {
  coinciden: "Coinciden reglas e IA",
  discrepan_grado: "Las verificaciones no coinciden del todo",
  discrepan_sentido: "Las verificaciones no coinciden",
  solo_reglas: "Solo verificación por reglas (la IA no pudo opinar)",
  tipo_no_factual: "No se evalúa como hecho",
};
