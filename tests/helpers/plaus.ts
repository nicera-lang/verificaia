import type { LlmPlausibility } from "../../src/core/schemas";

/** Respuesta del Motor 1 para pruebas (con todos los campos). */
export function plaus(over: Partial<LlmPlausibility> = {}): LlmPlausibility {
  return {
    category: "not_evaluable", domains: [], explanation: "", principle: "", contradictions: [], exceptions: [],
    alternative_explanations: [], limitations: "", satire_suspected: false, query_en: "", context_topic_es: "", confidence: 0.5,
    ...over,
  };
}
export const noHeadline = async () => ({ verdict: "not_evaluable" as const, explanation: "", exaggerations: [], omissions: [], body_quote: null });
