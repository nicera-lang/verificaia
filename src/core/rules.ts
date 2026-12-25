/**
 * Juez A: tabla de decisión versionada (Iteración 2, ajustada al MVP).
 * Se evalúa en orden; gana la primera regla que se cumple.
 * El juez de reglas no ve la opinión del juez LLM.
 */
import type { Claim, Evidence } from "./schemas";
import type { Label, Stance } from "./states";
import type { StatComparison } from "./statistics";
import { HIGH_LEVEL_TYPES, RETRACTED_TYPES } from "../connectors/pubmed";
import { notProofReason, usableAsProof } from "./reliability";
import { originGroups } from "./origins";

export const POLICY_VERSION = "rules-2026.12-v8";

/** Umbrales de prueba; se recalibrarán con datos etiquetados. */
export const THRESHOLDS = {
  strongStance: 0.8,
  minCheckworthy: 0.3,
  /** Confianza mínima de la comprobación de sentido común para la regla 13. */
  scienceImpossible: 0.85,
} as const;

/** Calidad metodológica por tipo de evidencia en el MVP. */
export function evidenceQuality(e: Evidence): number {
  if (e.kind === "statistic") return 1; // fuente primaria oficial
  if (e.kind === "scientific") {
    if (isRetracted(e)) return 0;
    return (e.pub_types ?? []).some((t) => HIGH_LEVEL_TYPES.includes(t)) ? 0.9 : 0.5;
  }
  return 0.85; // verificador profesional (ClaimReview)
}

export function isRetracted(e: Evidence): boolean {
  return (e.pub_types ?? []).some((t) => RETRACTED_TYPES.includes(t));
}

export interface ReadEvidence {
  evidence: Evidence;
  stance: Stance;
  /** Frase literal que justifica la postura (validada) o null. */
  quote: string | null;
  quote_valid: boolean;
  same_claim: "same" | "variant" | "different" | "not_applicable";
  confidence: number;
  stat: StatComparison | null;
  /** Rol de la evidencia estadística: periodo afirmado o último dato disponible. */
  stat_role?: "claimed_period" | "latest" | null;
  /** Parte concreta de la afirmación que respalda o contradice (según la IA lectora). */
  claim_part?: string | null;
  /** Quién fijó la postura: la IA lectora o la conclusión publicada del verificador. */
  decided_by?: "ia" | "conclusion_verificador";
  /** 3.3: en qué difiere la proposición de la fuente de la afirmación (si difiere). */
  mismatch?: string[];
  /** 3.4: nivel de coincidencia con la afirmación (solo «exacta» y «sustancial» prueban). */
  match_level?: import("./proposition").MatchLevel;
  /** 3.3: si el diseño del estudio sirve para lo que se quiere probar (eficacia, frecuencia…). */
  design_fit?: { fit: boolean; note: string | null };
}

export interface Coverage {
  factcheck_ok: boolean;
  statistics_applicable: boolean;
  statistics_ok: boolean;
  /** Literatura científica (PubMed) aplicable y consultada. */
  science_applicable?: boolean;
  science_ok?: boolean;
  /** Cobertura de prensa (GDELT) consultada. */
  news_ok?: boolean;
  /** Obras de referencia o literatura científica general consultadas por el Motor 2. */
  reference_ok?: boolean;
  /** 3.4: servicios que no se pudieron consultar (error o límite), para no confundir una búsqueda fallida con una sin resultados. */
  failed?: string[];
}

export interface RulesResult {
  label: Label;
  rule: number;
  reasons: string[];
  abstention_reason: string | null;
}

const MISLEADING_WORDS = [
  "engañoso", "engañosa", "sin contexto", "falta contexto", "fuera de contexto",
  "parcialmente", "medio verdad", "media verdad", "exagerado", "impreciso", "misleading",
  "missing context", "half true", "mostly false", "mostly true",
  // 3.3: calificaciones de Maldita.es y otros verificadores que piden matices.
  "alerta", "contexto", "desinfo", "desinformación", "descontextualizad", "needs context",
];

export function ratingSuggestsMisleading(rating: string | null): boolean {
  if (!rating) return false;
  const r = rating.toLowerCase();
  return MISLEADING_WORDS.some((w) => r.includes(w));
}

/** Una evidencia es sólida si su postura es clara y está justificada. */
export function isStrong(r: ReadEvidence): boolean {
  if (r.stance !== "supports" && r.stance !== "contradicts") return false;
  // Un titular de prensa o una enciclopedia nunca son prueba sólida por sí solos.
  if (r.evidence.kind === "news" || r.evidence.kind === "reference") return false;
  // Una fuente dudosa o no evaluada nunca cuenta como prueba sólida (3.3).
  if (!usableAsProof(r.evidence)) return false;
  if (r.evidence.kind === "statistic") {
    // La postura estadística la decide el código, no un modelo.
    return r.stat !== null && r.stat.verdict !== "not_comparable";
  }
  // Un artículo retractado nunca cuenta; un estudio aislado de bajo nivel tampoco
  // basta por sí solo: solo metaanálisis, revisiones sistemáticas, ensayos y guías.
  if (r.evidence.kind === "scientific" && evidenceQuality(r.evidence) < 0.8) return false;
  // 3.3: y su diseño debe servir para lo que se afirma (un ensayo no mide frecuencias).
  if (r.evidence.kind === "scientific" && r.design_fit?.fit === false) return false;
  // 3.3: lo revisado por la fuente no es la misma proposición.
  if (r.mismatch?.length) return false;
  // 3.4: solo una coincidencia exacta o sustancial puede ser respaldo directo.
  if (r.match_level && r.match_level !== "exacta" && r.match_level !== "sustancial") return false;
  // Una verificación publicada solo es prueba directa si trata la MISMA afirmación:
  // la de un contenido parecido (otro vídeo, otra foto) aporta contexto, no prueba (v2.6).
  if (r.evidence.kind === "factcheck" && r.same_claim !== "same" && r.decided_by !== "conclusion_verificador") return false;
  // Verificación previa o artículo: debe tratar la misma afirmación, con cita válida.
  return (
    (r.same_claim === "same" || r.same_claim === "variant") &&
    r.quote_valid &&
    r.confidence >= THRESHOLDS.strongStance
  );
}

/**
 * Respaldo de conocimiento establecido (v2.6): una obra de referencia o un
 * artículo científico que recoge expresamente la afirmación, con cita literal.
 * No basta para un suceso concreto (eso exige fuentes primarias), pero sí para
 * un dato general establecido. Los temas sensibles quedan fuera.
 */
export function isReferenceBacking(r: ReadEvidence): boolean {
  if (r.evidence.kind !== "reference" && r.evidence.kind !== "scientific") return false;
  if (r.stance !== "supports" && r.stance !== "contradicts") return false;
  if (!usableAsProof(r.evidence) || isRetracted(r.evidence)) return false;
  // 3.1: un estudio aislado (no revisión, metaanálisis, ensayo ni guía) no basta para
  // dar algo por cierto o falso: los bulos de salud suelen apoyarse en un estudio real mal leído.
  if (r.evidence.kind === "scientific" && evidenceQuality(r.evidence) < 0.8) return false;
  if (r.design_fit?.fit === false || r.mismatch?.length) return false;
  return (r.same_claim === "same" || r.same_claim === "variant") && r.quote_valid && r.confidence >= 0.7;
}

/** Resultado de la comprobación de sentido común, ya contrastada con artículos. */
export interface ScienceCheck {
  category: "impossible" | "very_unlikely" | "plausible" | "satire" | "not_applicable";
  confidence: number;
  principle: string;
  /** Artículos científicos fiables que respaldan el principio, con cita literal validada. */
  backing: number;
  /** Tema sensible (salud, elecciones, derecho): no se aplica la regla 15. */
  sensitive?: boolean;
  /** Tema de salud: la prensa (regla 14) no basta para confirmar nada (3.1). */
  health?: boolean;
}

export function judgeByRules(claim: Claim, readings: ReadEvidence[], coverage: Coverage, science?: ScienceCheck | null): RulesResult {
  const reasons: string[] = [];

  // Reglas 1–4: el tipo de afirmación fija el estado.
  if (claim.claim_type === "satire") return { label: "satire", rule: 1, reasons: ["El texto se identifica como humor o parodia."], abstention_reason: null };
  if (claim.claim_type === "opinion") return { label: "opinion", rule: 2, reasons: ["Es un juicio de valor, no un dato comprobable."], abstention_reason: null };
  if (claim.claim_type === "prediction") return { label: "prediction", rule: 3, reasons: ["Se refiere al futuro."], abstention_reason: null };
  if (claim.claim_type === "unverifiable" || claim.checkworthy < THRESHOLDS.minCheckworthy) {
    return { label: "unverifiable", rule: 4, reasons: ["Es demasiado vaga o no se puede contrastar con datos."], abstention_reason: null };
  }

  // Regla 5: ninguna fuente consultable respondió.
  if (!coverage.factcheck_ok && !coverage.statistics_ok && !coverage.science_ok && !coverage.news_ok && !coverage.reference_ok) {
    return { label: "insufficient", rule: 5, reasons: ["No se pudo consultar ninguna fuente."], abstention_reason: "source_unavailable" };
  }

  // Fuentes que se pronuncian pero no pueden ser prueba: se dice por qué (3.3).
  for (const r of readings) {
    if ((r.stance === "supports" || r.stance === "contradicts") && !usableAsProof(r.evidence)) {
      reasons.push(`No se usa como prueba ${r.evidence.source_name} (${notProofReason(r.evidence)})`);
    }
  }

  const strong = readings.filter(isStrong);
  const supports = strong.filter((r) => r.stance === "supports");
  const contradicts = strong.filter((r) => r.stance === "contradicts");
  const sources = (rs: ReadEvidence[]) => new Set(rs.map((r) => r.evidence.source_name));

  // Regla 6: fuentes sólidas en ambos sentidos, de orígenes distintos.
  if (supports.length > 0 && contradicts.length > 0) {
    const s = sources(supports);
    const c = sources(contradicts);
    const independent = [...c].some((x) => !s.has(x)) || [...s].some((x) => !c.has(x));
    const outdated =
      supports.some((r) => r.stat_role === "claimed_period") && contradicts.some((r) => r.stat_role === "latest");
    // Regla 8: correcto en su periodo, pero el dato más reciente ya no lo sostiene.
    if (outdated) {
      return { label: "outdated", rule: 8, reasons: ["La cifra coincide con un periodo anterior, pero no con el último dato oficial."], abstention_reason: null };
    }
    if (independent) {
      reasons.push("Hay fuentes sólidas que la apoyan y otras que la contradicen.");
      return { label: "disputed", rule: 6, reasons, abstention_reason: null };
    }
  }

  // Regla 7: un verificador concluye que es engañosa o le falta contexto.
  const misleadingFc = strong.find(
    (r) => r.evidence.kind === "factcheck" && ratingSuggestsMisleading(r.evidence.rating),
  );
  if (misleadingFc) {
    return {
      label: "misleading",
      rule: 7,
      reasons: [`${misleadingFc.evidence.source_name} la califica como «${misleadingFc.evidence.rating}».`, ...reasons],
      abstention_reason: null,
    };
  }

  // Regla 13: contradice un principio científico bien establecido y hay
  // artículos científicos fiables que respaldan ese principio con cita literal.
  // Nunca se aplica si alguna fuente sólida apoya la afirmación.
  if (
    science?.category === "impossible" &&
    science.confidence >= THRESHOLDS.scienceImpossible &&
    science.backing > 0 &&
    supports.length === 0
  ) {
    return {
      label: "refuted",
      rule: 13,
      reasons: [
        `Contradice un principio científico establecido: ${science.principle}`,
        `Lo respalda${science.backing === 1 ? " 1 artículo científico" : `n ${science.backing} artículos científicos`} con cita literal comprobada.`,
        ...contradicts.map(describe),
        ...reasons,
      ],
      abstention_reason: null,
    };
  }

  // Reglas 9 y 10.
  if (supports.length > 0 && contradicts.length === 0) {
    return { label: "supported", rule: 9, reasons: [...supports.map(describe), ...reasons], abstention_reason: null };
  }
  if (contradicts.length > 0 && supports.length === 0) {
    return { label: "refuted", rule: 10, reasons: [...contradicts.map(describe), ...reasons], abstention_reason: null };
  }

  // Regla 14: sin fuentes primarias, pero al menos dos medios independientes
  // lo publican y ninguno lo desmiente → confirmado de forma provisional
  // (la síntesis lo marca como pendiente de fuente primaria).
  const newsFor = readings.filter((r) => r.evidence.kind === "news" && r.stance === "supports" && r.quote_valid && r.same_claim !== "different" && !r.mismatch?.length && r.confidence >= THRESHOLDS.strongStance);
  const newsAgainst = readings.filter((r) => r.evidence.kind === "news" && r.stance === "contradicts" && r.quote_valid && r.same_claim !== "different");
  // 3.1: en salud, que la prensa lo publique no lo confirma (los mitos de salud se repiten
  // en muchos medios); hace falta un verificador, un organismo oficial o una revisión científica.
  if (!science?.health && supports.length === 0 && contradicts.length === 0 && newsAgainst.length === 0 && originGroups(newsFor.map((r) => r.evidence)).length >= 2) {
    return {
      label: "supported",
      rule: 14,
      reasons: [`Lo publican ${originGroups(newsFor.map((r) => r.evidence)).length} medios que parecen independientes (estimado por dominio, agencia y titular; no se ha podido comprobar de qué fuente original parte cada uno). No se ha encontrado la fuente primaria: es un respaldo provisional.`, ...newsFor.map(describe), ...reasons],
      abstention_reason: null,
    };
  }

  // Regla 15 (v2.6): conocimiento establecido. Obras de referencia o artículos que
  // recogen expresamente la afirmación (cita literal), sin nada sólido en contra.
  // Solo para datos generales (no sucesos concretos con fecha o lugar) y fuera de
  // temas sensibles; el resultado es siempre provisional (lo marca el pipeline).
  if (!claim.temporal_scope && !science?.sensitive) {
    const refFor = readings.filter((r) => isReferenceBacking(r) && r.stance === "supports");
    const refAgainst = readings.filter((r) => isReferenceBacking(r) && r.stance === "contradicts");
    if (refFor.length > 0 && refAgainst.length === 0 && contradicts.length === 0) {
      return { label: "supported", rule: 15, reasons: ["Una obra de referencia o un artículo científico lo recoge expresamente (cita literal comprobada); no se ha encontrado una fuente sólida en contra. No es una verificación primaria: es un respaldo provisional de un dato general.", ...refFor.map(describe), ...reasons], abstention_reason: null };
    }
    if (refAgainst.length > 0 && refFor.length === 0 && supports.length === 0) {
      return { label: "refuted", rule: 15, reasons: ["Una obra de referencia o un artículo científico lo contradice expresamente (cita literal comprobada); no se ha encontrado una fuente sólida a favor. No es una verificación primaria: es un resultado provisional sobre un dato general.", ...refAgainst.map(describe), ...reasons], abstention_reason: null };
    }
  }

  // Regla 11: se buscó con fuentes adecuadas y no hay nada sólido.
  // La ausencia de pruebas nunca lleva a "Refutada".
  if ((coverage.statistics_applicable && coverage.statistics_ok) || (coverage.science_applicable && coverage.science_ok) || coverage.news_ok || coverage.reference_ok) {
    return {
      label: "unproven",
      rule: 11,
      reasons: ["Se consultaron fuentes adecuadas y ninguna fiable permite confirmarla o desmentirla. No encontrar pruebas no demuestra que sea falsa.", ...(coverage.failed?.length ? [`Además, no se pudo consultar: ${coverage.failed.join(", ")}.`] : []), ...reasons],
      abstention_reason: "no_relevant_evidence",
    };
  }

  // Regla 12: solo se abstiene por falta de DATOS cuando las fuentes adecuadas no
  // pudieron consultarse (no por la mera ausencia de una verificación previa).
  // 3.4: se distingue la búsqueda FALLIDA (un servicio no respondió) de la búsqueda SIN
  // RESULTADOS (respondió y no había nada aplicable). Ninguna de las dos indica falsedad.
  const failed = coverage.failed ?? [];
  return {
    label: "insufficient",
    rule: 12,
    reasons: [
      coverage.statistics_applicable
        ? "Las fuentes estadísticas no respondieron (búsqueda fallida)."
        : failed.length
          ? `Búsqueda fallida: no se pudo consultar ${failed.join(", ")}. Solo respondieron las verificaciones previas, sin nada aplicable.`
          : "Búsqueda sin resultados: las verificaciones previas no tratan esta afirmación y no hay otras fuentes aplicables.",
      "Esto no indica que sea verdadera ni falsa.",
      ...reasons,
    ],
    abstention_reason: coverage.statistics_applicable || failed.length ? "source_unavailable" : "no_relevant_evidence",
  };
}

function describe(r: ReadEvidence): string {
  if (r.evidence.kind === "statistic" && r.stat) return r.stat.explanation;
  return `${r.evidence.source_name}: «${r.quote ?? r.evidence.rating ?? r.evidence.title}».`;
}
