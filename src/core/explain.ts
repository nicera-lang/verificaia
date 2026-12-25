/**
 * Explicación en tres preguntas (3.3): qué se ha podido comprobar, qué evidencia
 * sostiene el resultado y qué sigue sin demostrarse. Se construye solo con lo que
 * ya decidieron las reglas (sin IA) para que la explicación no pueda presentar el
 * contexto como respaldo, una coincidencia parcial como total ni un resultado
 * provisional como seguro.
 */
import { claimCoverage } from "./factcheck-match";
import { originGroups } from "./origins";
import { usableAsProof } from "./reliability";
import { isReferenceBacking, isStrong, type ReadEvidence } from "./rules";
import type { Claim } from "./schemas";
import type { Label } from "./states";

export interface Explain3 {
  checked: string;
  evidence: string;
  unproven: string;
  /** 3.4: por qué se emite este resultado, en una frase. */
  why?: string;
}

const WHY: Partial<Record<Label, string>> = {
  supported: "Se da por cierta porque una fuente que cuenta como prueba trata exactamente lo mismo y ninguna sólida la contradice.",
  refuted: "Se da por falsa porque una fuente que cuenta como prueba trata exactamente lo mismo y la contradice; no por falta de pruebas.",
  misleading: "Se considera engañosa porque un verificador que trata la misma afirmación concluye que exagera, omite contexto o mezcla datos.",
  disputed: "Está en disputa porque hay fuentes sólidas en los dos sentidos.",
  outdated: "La cifra fue cierta en su momento, pero el dato oficial más reciente ya no la sostiene.",
  unproven: "No se puede dar por cierta ni por falsa: las fuentes consultadas no la demuestran ni la desmienten.",
  insufficient: "No hay datos suficientes: las fuentes adecuadas no respondieron o no tratan esta afirmación.",
};

const KIND: Record<ReadEvidence["evidence"]["kind"], string> = {
  factcheck: "verificación publicada", statistic: "dato oficial", scientific: "estudio científico", news: "titular de prensa", reference: "obra de referencia",
};

const unique = <T,>(xs: T[]) => [...new Set(xs)];

export function buildExplain3(x: {
  claim: Claim;
  readings: ReadEvidence[];
  label: Label;
  provisional: boolean;
  nonFactual: boolean;
  headlineOnly: boolean;
}): Explain3 {
  if (x.nonFactual) {
    return {
      checked: "Nada como hecho: es una opinión, una predicción, humor o algo demasiado general.",
      evidence: "No aplica: una opinión o una predicción no se pueden declarar verdaderas o falsas.",
      unproven: "Si contiene datos concretos, analízalos por separado como afirmaciones de hecho.",
    };
  }
  const strong = x.readings.filter(isStrong);
  const refs = x.readings.filter((r) => !isStrong(r) && isReferenceBacking(r));
  const decisive = [...strong, ...refs];
  const stats = x.readings.filter((r) => r.evidence.kind === "statistic" && r.stat);

  // 1. Qué se ha comprobado.
  const parts = unique(decisive.map((r) => r.claim_part?.trim()).filter((p): p is string => !!p && p.length > 3));
  const statDone = stats.filter((r) => r.stat!.verdict !== "not_comparable");
  let checked: string;
  if (parts.length) checked = `Se ha comprobado: ${parts.map((p) => `«${p}»`).join("; ")}.`;
  else if (statDone.length) checked = `Se ha comprobado la cifra con el dato oficial: ${statDone[0]!.stat!.explanation}`;
  else if (decisive.length) checked = "Se ha comprobado la afirmación completa con una fuente que trata lo mismo.";
  else checked = "No se ha podido comprobar ninguna parte con una fuente que trate exactamente esta afirmación.";

  // 2. Qué la sostiene.
  const describe = (r: ReadEvidence) => {
    const role = isStrong(r)
      ? r.evidence.fragment.startsWith("Titular de la verificación") ? "titular de un verificador, pendiente de leer la verificación completa" : "prueba directa"
      : "respaldo provisional; no es una verificación primaria";
    return `${r.evidence.source_name} (${KIND[r.evidence.kind]}: ${role})`;
  };
  const context = x.readings.filter((r) => !decisive.includes(r) && r.stance !== "insufficient"
    && (r.stance === "supports" || r.stance === "contradicts" || r.mismatch?.length || !usableAsProof(r.evidence) || r.design_fit?.fit === false));
  let evidence = decisive.length
    ? `Lo sostiene: ${unique(decisive.map(describe)).join("; ")}.`
    : "Ninguna fuente sostiene un resultado firme.";
  // 3.4: no decir «varias fuentes» si comparten origen.
  if (decisive.length > 1) {
    const origins = originGroups(decisive.map((r) => r.evidence)).length;
    if (origins < decisive.length) evidence += ` Proceden de ${origins === 1 ? "un mismo origen" : `${origins} orígenes distintos`}, no de ${decisive.length} fuentes independientes.`;
  }
  if (context.length) evidence += ` ${context.length === 1 ? "Otra fuente se ha consultado" : `Otras ${context.length} fuentes se han consultado`} solo como contexto (no tratan exactamente lo mismo o no cuentan como prueba).`;

  // 3. Qué sigue sin demostrarse.
  const pending: string[] = [];
  if (x.label === "unproven" || x.label === "insufficient") pending.push("No se ha encontrado prueba suficiente a favor ni en contra: no demostrado no significa falso.");
  const mism = unique(x.readings.flatMap((r) => r.mismatch ?? []));
  if (mism.length) pending.push(`Hay verificaciones sobre una afirmación parecida, pero no idéntica: ${mism.slice(0, 2).join(" ")}`);
  const notComparable = stats.filter((r) => r.stat!.verdict === "not_comparable");
  if (notComparable.length && !statDone.length) pending.push("El dato oficial encontrado no es comparable con la cifra de la afirmación.");
  if (parts.length) {
    const cov = claimCoverage(x.claim.claim_text, parts.join(" "));
    if (cov < 0.7) pending.push("El resto de la afirmación no se ha comprobado.");
  }
  if (x.headlineOnly) pending.push("Solo se conoce el titular del verificador: conviene leer la verificación completa.");
  if (x.provisional && !pending.length) pending.push("El resultado es provisional: puede cambiar si aparece una fuente primaria o una verificación de esta misma afirmación.");
  if (!pending.length) pending.push("Nada relevante según las fuentes consultadas; revisa las fuentes enlazadas si vas a difundirlo.");
  const why = x.provisional && (x.label === "supported" || x.label === "refuted")
    ? `${WHY[x.label]} Es provisional: el respaldo no es una verificación primaria o falta confirmarlo.`
    : WHY[x.label] ?? "";
  return { checked, evidence, unproven: pending.join(" "), why };
}
