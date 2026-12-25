/**
 * Validación de coherencia interna (v2.6). Antes de devolver un resultado se
 * comprueba que el veredicto está respaldado por lo que se ha encontrado y que
 * los campos que ve la interfaz no se contradicen. Si algo no cuadra, se elige
 * el estado más prudente y se informa: nunca se devuelve un resultado
 * internamente inconsistente.
 */
import type { JointView } from "./engines";
import { RELATION_TEXT, relationOf } from "./engines";
import type { ReadEvidence } from "./rules";
import { isReferenceBacking, isStrong } from "./rules";

export interface ConsistencyInput {
  joint: JointView;
  readings: ReadEvidence[];
  /** Regla documental aplicada (14 = medios, 15 = referencia). */
  docRule: number;
  /** El Motor 1 refuta con un principio científico respaldado por artículos. */
  scienceBacked: boolean;
}

export interface ConsistencyResult { fixes: string[] }

export function enforceConsistency(x: ConsistencyInput): ConsistencyResult {
  const fixes: string[] = [];
  const j = x.joint;
  const strongFor = x.readings.some((r) => isStrong(r) && r.stance === "supports");
  const strongAgainst = x.readings.some((r) => isStrong(r) && r.stance === "contradicts");
  const refFor = x.readings.some((r) => isReferenceBacking(r) && r.stance === "supports");
  const refAgainst = x.readings.some((r) => isReferenceBacking(r) && r.stance === "contradicts");

  // 1. «Verdadero» exige pruebas a favor (sólidas, de referencia o de varios medios).
  if (j.label === "supported" && !strongFor && !refFor && x.docRule !== 14) {
    downgrade(j, "Se ha corregido una incoherencia: el resultado «confirmado» no tenía pruebas a favor y se ha cambiado a «sin evidencias suficientes».");
    fixes.push("supported_without_evidence");
  }
  // 2. «Falso» exige pruebas en contra; la ausencia de pruebas nunca demuestra falsedad.
  if (j.label === "refuted" && !strongAgainst && !refAgainst && !x.scienceBacked) {
    downgrade(j, "Se ha corregido una incoherencia: el resultado «desmentido» no tenía pruebas en contra y se ha cambiado a «sin evidencias suficientes».");
    fixes.push("refuted_without_evidence");
  }
  // 3. La relación entre motores y su texto salen del mismo estado.
  const state = relationOf(j.engines);
  if (j.relation.state !== state || j.relation.text !== RELATION_TEXT[state] || j.engines_text !== RELATION_TEXT[state]) {
    j.relation = { state, text: RELATION_TEXT[state] };
    j.engines_text = RELATION_TEXT[state];
    fixes.push("relation_text");
  }
  // 5 (3.4). Un resultado provisional no puede tener confianza alta: la certeza y la
  // provisionalidad que ve la persona deben decir lo mismo.
  if (j.provisional && j.confidence === "alta") {
    j.confidence = "media";
    fixes.push("provisional_confidence");
  }
  // 4. Sin evidencias, la confianza no puede ser alta.
  if (j.abstained && j.confidence !== "baja") {
    j.confidence = "baja";
    fixes.push("abstention_confidence");
  }
  return { fixes };
}

function downgrade(j: JointView, why: string) {
  j.label = "unproven";
  j.provisional = true;
  j.confidence = "baja";
  j.abstained = true;
  j.title = "Sin evidencias suficientes";
  j.unknowns = [...j.unknowns, why];
}
