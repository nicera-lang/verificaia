/**
 * Los 11 estados de evaluación de VerificaIA, sus textos en lenguaje claro
 * y el orden de prudencia que se usa cuando dos evaluaciones discrepan.
 */

export const LABELS = [
  "supported",
  "refuted",
  "misleading",
  "unproven",
  "disputed",
  "outdated",
  "satire",
  "opinion",
  "prediction",
  "unverifiable",
  "insufficient",
] as const;

export type Label = (typeof LABELS)[number];

/** Textos que ve la persona usuaria (Iteración 3, lenguaje claro). */
export const PLAIN_TEXT: Record<Label, string> = {
  supported: "Las fuentes lo confirman",
  refuted: "Las fuentes lo contradicen",
  misleading: "Tiene parte de verdad, pero engaña",
  unproven: "No hemos encontrado pruebas",
  disputed: "Las fuentes fiables no se ponen de acuerdo",
  outdated: "Fue cierto, pero ya no",
  satire: "Es humor, no una noticia",
  opinion: "Es una opinión, no un dato",
  prediction: "Habla del futuro; no se puede comprobar aún",
  unverifiable: "No se puede comprobar con datos",
  insufficient: "No tenemos datos suficientes para decir nada",
};

/** Nombre técnico en español (informes y exportación). */
export const TECHNICAL_NAME: Record<Label, string> = {
  supported: "Respaldada",
  refuted: "Refutada",
  misleading: "Engañosa o fuera de contexto",
  unproven: "No demostrada",
  disputed: "En disputa",
  outdated: "Desactualizada",
  satire: "Sátira o parodia",
  opinion: "Opinión o juicio de valor",
  prediction: "Predicción",
  unverifiable: "No verificable",
  insufficient: "Información insuficiente",
};

/**
 * Orden de prudencia para afirmaciones factuales: cuanto menor el índice,
 * más prudente. Los estados no factuales (sátira, opinión, predicción,
 * no verificable) no compiten en este orden: los fija el tipo de afirmación.
 */
export const PRUDENCE_ORDER: readonly Label[] = [
  "insufficient",
  "unproven",
  "disputed",
  "misleading",
  "outdated",
  "supported",
  "refuted",
];

export function prudenceRank(label: Label): number {
  const i = PRUDENCE_ORDER.indexOf(label);
  return i === -1 ? -1 : i;
}

/** Devuelve el más prudente de dos estados factuales. */
export function morePrudent(a: Label, b: Label): Label {
  const ra = prudenceRank(a);
  const rb = prudenceRank(b);
  if (ra === -1) return b;
  if (rb === -1) return a;
  return ra <= rb ? a : b;
}

/** Estados con sentido opuesto: su discrepancia se muestra como "En disputa". */
export function areOpposite(a: Label, b: Label): boolean {
  return (a === "supported" && b === "refuted") || (a === "refuted" && b === "supported");
}

export const CLAIM_TYPES = [
  "factual",
  "statistical",
  "causal",
  "attributed_quote",
  "opinion",
  "prediction",
  "satire",
  "unverifiable",
] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

export const STANCES = ["supports", "contradicts", "neutral", "insufficient"] as const;
export type Stance = (typeof STANCES)[number];

export type Confidence = "alta" | "media" | "baja";
