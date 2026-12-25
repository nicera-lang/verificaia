/**
 * Doble motor independiente + síntesis.
 *
 *  Motor 1 · Sentido común y razonamiento científico (CommonSenseView):
 *    plausibilidad según el conocimiento consolidado y la lógica, sin depender
 *    de que la noticia aparezca en Internet.
 *  Motor 2 · Verificación documental (DocumentaryView): ¿qué fuentes y
 *    evidencias muestran que ha ocurrido (o no)? Reglas fijas + juez IA.
 *  Motor 3 · Conclusión conjunta (JointView): compara los dos sin hacer una
 *    media; contempla los siete casos del diseño y puede abstenerse.
 *
 * Regla fundamental: una noticia no es falsa porque parezca absurda, ni es
 * verdadera porque parezca razonable.
 */
import type { Claim, Evidence, PlausibilityCategory } from "./schemas";
import type { Label } from "./states";
import { PLAIN_TEXT } from "./states";
import type { ReadEvidence } from "./rules";
import { evidenceQuality, isReferenceBacking, isRetracted, isStrong } from "./rules";
import { assessSource, usableAsProof, weakDesign } from "./reliability";
import type { LogicIssue } from "./logic";

/* ---------- Evidencias: tipo, calidad e independencia ---------- */

export type EvidenceType = "directa" | "indirecta" | "contexto" | "no_comprobada";
export type QualityLevel = "alta" | "media" | "baja";

export const SPECIALIZATION: Record<Evidence["kind"], string> = {
  statistic: "Organismo estadístico oficial",
  factcheck: "Organización de verificación",
  scientific: "Publicación académica",
  news: "Medio de comunicación (solo titular)",
  reference: "Enciclopedia colaborativa (contexto)",
};

/** Correspondencia entre la evidencia y lo que se quiere comprobar (v2.6). */
export type Correspondence = "misma_afirmacion" | "afirmacion_similar" | "contenido_relacionado" | "otro_hecho" | "contexto" | "irrelevante";
export const CORRESPONDENCE_TEXT: Record<Correspondence, string> = {
  misma_afirmacion: "Trata la misma afirmación",
  afirmacion_similar: "Trata una afirmación parecida, no idéntica: no prueba el contenido exacto",
  contenido_relacionado: "Contenido relacionado (mismo tema): no la demuestra",
  otro_hecho: "Se refiere a otro hecho (cambia la fecha, el lugar, el protagonista, la cifra o el sentido)",
  contexto: "Aporta contexto general",
  irrelevante: "No trata de esta afirmación",
};
/** Pertinencia documental: qué aporta realmente la fuente. */
export type Pertinence = "demuestra" | "contradice" | "respaldo_provisional" | "contexto" | "relacionada_insuficiente" | "irrelevante";
export const PERTINENCE_TEXT: Record<Pertinence, string> = {
  demuestra: "Respalda directamente la afirmación",
  contradice: "Contradice directamente la afirmación",
  respaldo_provisional: "Respaldo provisional de un dato general (no es una verificación primaria)",
  contexto: "Aporta contexto científico, histórico o temporal",
  relacionada_insuficiente: "Relacionada con el tema, pero insuficiente para demostrarla",
  irrelevante: "Irrelevante: no se usa",
};

export interface EvidenceAssessment {
  correspondence: Correspondence;
  pertinence: Pertinence;
  evidence_type: EvidenceType;
  quality: QualityLevel;
  quality_reasons: string[];
  specialization: string;
}

/**
 * Distingue la fiabilidad de la FUENTE (reliability.ts) de la calidad de esta
 * EVIDENCIA concreta: qué aporta y cuánto se relaciona con la afirmación.
 */
export function assessEvidence(r: ReadEvidence): EvidenceAssessment {
  const e = r.evidence;
  const reasons: string[] = [];
  const pronounces = r.stance === "supports" || r.stance === "contradicts";
  let type: EvidenceType;
  if (r.stance === "insufficient") type = "no_comprobada";
  else if (e.kind === "reference") type = "contexto";
  else if (e.kind === "statistic") type = r.stat && r.stat.verdict !== "not_comparable" ? "directa" : "contexto";
  else if (!pronounces) type = "contexto";
  else if (e.kind === "news") type = "indirecta";
  else if (r.same_claim === "same" && r.quote_valid) type = "directa";
  else if (r.same_claim === "variant" || r.same_claim === "not_applicable" || e.kind === "scientific") type = "indirecta";
  else type = "no_comprobada";

  let score = 0;
  if (e.kind === "statistic") {
    score += 2;
    reasons.push("Dato oficial con metodología pública.");
    if (e.data?.flags && /p/.test(e.data.flags)) { score -= 1; reasons.push("El dato es provisional."); }
  } else if (e.kind === "factcheck") {
    if (e.rating) { score += 1; reasons.push(`Conclusión explícita del verificador: «${e.rating}».`); } else reasons.push("El verificador no publica una conclusión explícita.");
    if (e.published_at) score += 0.5; else reasons.push("Sin fecha de publicación.");
  } else if (e.kind === "scientific") {
    if (isRetracted(e)) { score -= 3; reasons.push("Publicación retractada: no cuenta como evidencia."); }
    else if (evidenceQuality(e) >= 0.8) { score += 1.5; reasons.push("Tipo de estudio de alto nivel (revisión sistemática, metaanálisis, ensayo o guía)."); }
    else { score += 0.5; reasons.push("Estudio o artículo aislado: no basta por sí solo."); }
  } else if (e.kind === "news") {
    reasons.push("Solo se conoce el titular: indica que se ha publicado, no que esté comprobado.");
  } else {
    reasons.push("Obra de referencia colaborativa: sirve de contexto, no de prueba.");
  }
  if (pronounces && e.kind !== "statistic") {
    if (r.quote_valid) { score += 1; reasons.push("La cita se ha comprobado literalmente en la fuente."); }
    else { score -= 0.5; reasons.push("No hay cita literal comprobada."); }
  }
  if (r.same_claim === "different" && e.kind !== "reference") reasons.push("Trata de un asunto distinto al de la afirmación.");
  const lvl = assessSource(e).level;
  if (lvl === "dudosa") { score -= 2; reasons.push("Fuente marcada como dudosa: no se usa como prueba."); }
  else if (lvl === "no_evaluada") { score -= 1; reasons.push("Fuente no evaluada por VER-ÍA: no se usa como prueba concluyente."); }
  else if (weakDesign(e)) reasons.push("Diseño de estudio de bajo nivel: cuenta como señal, no como prueba.");
  if (r.mismatch?.length) reasons.push(`No es la misma proposición: ${r.mismatch.join(" ")}`);
  if (r.design_fit?.fit === false && r.design_fit.note) reasons.push(r.design_fit.note);
  const quality: QualityLevel = score >= 2 ? "alta" : score >= 1 ? "media" : "baja";
  const correspondence: Correspondence = e.kind === "statistic"
    ? (r.stat && r.stat.verdict !== "not_comparable" ? "misma_afirmacion" : "contexto")
    : r.match_level === "incorrecta" ? "otro_hecho"
    : r.match_level === "tematica" ? "contenido_relacionado"
    : r.mismatch?.length || r.match_level === "parcial" ? "afirmacion_similar"
    : r.decided_by === "conclusion_verificador" || r.same_claim === "same" ? "misma_afirmacion"
    : r.same_claim === "variant" ? "afirmacion_similar"
    : r.same_claim === "not_applicable" ? "contexto"
    : pronounces ? "contenido_relacionado" : "irrelevante";
  // 3.3: solo una prueba sólida «demuestra» o «contradice». El respaldo de una obra de
  // referencia o de un estudio general es provisional y se presenta como tal.
  const strong = isStrong(r);
  const pertinence: Pertinence = strong && r.stance === "supports" ? "demuestra"
    : strong && r.stance === "contradicts" ? "contradice"
    : isReferenceBacking(r) ? "respaldo_provisional"
    : correspondence === "irrelevante" ? "irrelevante"
    : correspondence === "contexto" || e.kind === "reference" ? "contexto"
    : "relacionada_insuficiente";
  return { correspondence, pertinence, evidence_type: type, quality, quality_reasons: reasons, specialization: SPECIALIZATION[e.kind] };
}

export { originGroups } from "./origins";
import { originGroups } from "./origins";

/* ---------- Transparencia: qué se consultó y con qué resultado ---------- */

export type CheckStatus = "con_resultados" | "sin_resultados" | "no_ejecutada" | "error" | "limite" | "no_aplica";
export interface ServiceCheck { service: string; status: CheckStatus; detail?: string }
export const CHECK_TEXT: Record<CheckStatus, string> = {
  con_resultados: "Consultado: encontró resultados",
  sin_resultados: "Consultado: sin resultados",
  no_ejecutada: "No se ha ejecutado",
  error: "No se pudo consultar (error)",
  limite: "No se pudo consultar (límite del servicio gratuito)",
  no_aplica: "No aplicable a esta afirmación",
};

/* ---------- Motor 1 ---------- */

export const CATEGORY_TEXT: Record<PlausibilityCategory, string> = {
  compatible: "Compatible con el conocimiento establecido",
  plausible_unproven: "Plausible, pero no demostrada",
  extraordinary: "Extraordinaria: necesita pruebas sólidas",
  contradicts_established: "Contradice conocimientos consolidados",
  logically_impossible: "Lógicamente imposible tal como se describe",
  not_evaluable: "No evaluable con conocimientos generales",
};

export interface CommonSenseView {
  category: PlausibilityCategory;
  title: string;
  explanation: string;
  principle: string;
  domains: string[];
  contradictions: string[];
  exceptions: string[];
  alternative_explanations: string[];
  limitations: string[];
  logic_issues: LogicIssue[];
  satire_suspected: boolean;
  confidence: number;
  /** Artículos académicos que respaldan el principio, con cita literal comprobada. */
  backing: { evidence_id: string; source_name: string; title: string; url: string; quote: string }[];
  /** Contexto complementario (Wikipedia), con fragmento citado. */
  context: { source_name: string; title: string; url: string; quote: string | null }[];
  databases: string[];
  searched: boolean;
  evaluated_by: "ia_y_reglas" | "solo_reglas" | "no_evaluado";
}

/* ---------- Motor 2 ---------- */

export interface TemporalView {
  event_period: string | null;
  published_at: string | null;
  modified_at: string | null;
  data_period: string | null;
  current_period: string | null;
  at_publication: string | null;
  current: string | null;
  note: string | null;
}

export interface DocumentaryView {
  label: Label;
  title: string;
  provisional: boolean;
  agreement: string;
  confidence: string;
  summary: string;
  confirmations: string[];
  refutations: string[];
  independent_origins: number;
  origin_groups: string[][];
  checks: ServiceCheck[];
  search_limitations: string[];
  temporal: TemporalView | null;
}

export function documentaryFacts(readings: ReadEvidence[]) {
  const strong = readings.filter(isStrong);
  const sup = strong.filter((r) => r.stance === "supports");
  const con = strong.filter((r) => r.stance === "contradicts");
  const newsSup = readings.filter((r) => r.evidence.kind === "news" && r.stance === "supports" && r.quote_valid && r.same_claim !== "different");
  const newsCon = readings.filter((r) => r.evidence.kind === "news" && r.stance === "contradicts" && r.quote_valid && r.same_claim !== "different");
  return { strong, sup, con, newsSup, newsCon, newsSupOrigins: originGroups(newsSup.map((r) => r.evidence)).length };
}

const describe = (r: ReadEvidence) =>
  `${r.evidence.source_name}${r.evidence.published_at ? ` (${r.evidence.published_at.slice(0, 10)})` : ""}: ${r.stat?.explanation ?? r.quote ?? r.evidence.title}`;

export function buildDocumentary(args: {
  label: Label; provisional: boolean; agreementText: string; confidence: string;
  readings: ReadEvidence[]; checks: ServiceCheck[]; searchLimitations: string[]; temporal: TemporalView | null;
}): DocumentaryView {
  const { readings } = args;
  const pron = readings.filter((r) => (r.stance === "supports" || r.stance === "contradicts") && usableAsProof(r.evidence) && r.evidence.kind !== "reference");
  const confirmations = pron.filter((r) => r.stance === "supports").map(describe);
  const refutations = pron.filter((r) => r.stance === "contradicts").map(describe);
  const groups = originGroups(pron.map((r) => r.evidence));
  const ran = args.checks.filter((c) => c.status === "con_resultados" || c.status === "sin_resultados").length;
  const failed = args.checks.filter((c) => c.status === "error" || c.status === "limite").length;
  const summary = pron.length
    ? `${confirmations.length} ${confirmations.length === 1 ? "evidencia la apoya" : "evidencias la apoyan"} y ${refutations.length} ${refutations.length === 1 ? "la contradice" : "la contradicen"}, de ${groups.length} ${groups.length === 1 ? "origen independiente" : "orígenes independientes"}.`
    : ran === 0
      ? "No se pudo consultar ninguna fuente documental."
      : `Se consultaron ${ran} ${ran === 1 ? "servicio" : "servicios"}${failed ? ` (${failed} no ${failed === 1 ? "respondió" : "respondieron"})` : ""} y ninguna fuente se pronuncia sobre la afirmación.`;
  return {
    label: args.label,
    title: PLAIN_TEXT[args.label],
    provisional: args.provisional,
    agreement: args.agreementText,
    confidence: args.confidence,
    summary,
    confirmations,
    refutations,
    independent_origins: groups.length,
    origin_groups: groups,
    checks: args.checks,
    search_limitations: args.searchLimitations,
    temporal: args.temporal,
  };
}

/* ---------- Motor 3: síntesis ---------- */

export type JointCase = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export const CASE_TEXT: Record<JointCase, string> = {
  0: "No es una afirmación de hecho comprobable",
  1: "Los dos análisis coinciden",
  2: "Anomalía sin pruebas suficientes: extraordinaria y pendiente de verificación",
  3: "Parecía improbable, pero hay pruebas sólidas",
  4: "Posible, pero no documentada",
  5: "Los dos análisis discrepan",
  6: "Hay fuentes contradictorias",
  7: "Hay una explicación alternativa a investigar",
  8: "Coincide con el conocimiento establecido y una obra de referencia lo recoge",
};

export interface JointView {
  label: Label;
  title: string;
  case: JointCase;
  case_text: string;
  engines: "coinciden" | "discrepan" | "se_complementan" | "sin_contraste" | "no_aplica";
  engines_text: string;
  argument: string[];
  determinant: string[];
  unknowns: string[];
  recommendations: string[];
  alternatives: string[];
  extraordinary: boolean;
  abstained: boolean;
  provisional: boolean;
  confidence: "alta" | "media" | "baja";
  /** Relación entre motores: única fuente de verdad para el estado y su texto (v2.6). */
  relation: { state: RelationState; text: string };
  /** Qué justifica el grado de confianza (cualitativo, sin porcentajes). */
  confidence_basis: string[];
}

/** Estados inequívocos de la relación entre el Motor 1 y el Motor 2. */
export type RelationState = "coincidencia" | "coincidencia_parcial" | "desacuerdo" | "no_evaluable";
export const RELATION_TEXT: Record<RelationState, string> = {
  coincidencia: "Coincidencia: el sentido común y la verificación documental apuntan en la misma dirección.",
  coincidencia_parcial: "Coincidencia parcial: cada análisis aporta una parte distinta y no se contradicen.",
  desacuerdo: "Desacuerdo: el sentido común y la verificación documental llegan a conclusiones distintas; se explica por qué.",
  no_evaluable: "No evaluable: falta información en uno de los dos análisis para compararlos.",
};
export function relationOf(engines: JointView["engines"]): RelationState {
  return engines === "coinciden" ? "coincidencia" : engines === "se_complementan" ? "coincidencia_parcial" : engines === "discrepan" ? "desacuerdo" : "no_evaluable";
}

const ENGINES_TEXT = {
  coinciden: "El sentido común y la verificación documental apuntan en la misma dirección.",
  discrepan: "El sentido común y la verificación documental no coinciden; se explica por qué.",
  se_complementan: "Un análisis aporta lo que el otro no puede: se combinan sin contradecirse.",
  sin_contraste: "La verificación documental no encontró pruebas en ningún sentido: solo cuenta el razonamiento de sentido común, que no basta para concluir.",
  no_aplica: "No se comparan: no es una afirmación de hecho o el sentido común no puede evaluarla.",
} as const;

const NON_FACTUAL = new Set(["opinion", "prediction", "satire", "unverifiable"]);
const ANOMALY = new Set<PlausibilityCategory>(["extraordinary", "contradicts_established", "logically_impossible"]);
const ABSTAIN = new Set<Label>(["insufficient", "unproven", "unverifiable"]);

export const SCIENCE_REFUTE_CONFIDENCE = 0.85;

/** Une frases en una lista legible, sin puntos finales duplicados. */
const joinList = (xs: string[]) => xs.map((x) => x.trim().replace(/[.;]+$/, "")).join("; ");

export function synthesize(input: {
  claim: Claim;
  m1: CommonSenseView;
  doc: { label: Label; provisional: boolean; confidence: "alta" | "media" | "baja"; rule?: number };
  readings: ReadEvidence[];
  checks: ServiceCheck[];
}): JointView {
  const { claim, m1, doc, readings } = input;
  const f = documentaryFacts(readings);
  const argument: string[] = [];
  const determinant: string[] = [];
  const unknowns: string[] = [];
  const recs: string[] = [];
  const alternatives = [...m1.alternative_explanations];
  const anomaly = ANOMALY.has(m1.category);
  const backed = m1.backing.length > 0;
  const firmScienceRefute = m1.category === "contradicts_established" && backed && m1.confidence >= SCIENCE_REFUTE_CONFIDENCE;

  let label: Label = doc.label;
  let jc: JointCase = 0;
  let engines: JointView["engines"] = "no_aplica";
  let title = PLAIN_TEXT[doc.label];
  let provisional = doc.provisional;
  let confidence = doc.confidence;
  let extraordinary = false;

  const refReadings = readings.filter(isReferenceBacking);
  const docDet = [...f.sup, ...f.con, ...refReadings.filter((r) => !f.strong.includes(r))].map(describe);

  if (NON_FACTUAL.has(claim.claim_type)) {
    jc = 0;
    argument.push("Es una opinión, una predicción, humor o algo demasiado general: no se puede declarar verdadero o falso.");
  } else if (m1.satire_suspected && f.strong.length === 0) {
    jc = 7; engines = "se_complementan";
    label = "unproven"; provisional = true; confidence = "baja";
    title = "Puede ser humor o sátira: compruébalo en la fuente original";
    argument.push("Por su forma parece humor o parodia, y no hay fuentes que lo traten como un hecho real.");
    recs.push("Comprueba si procede de una web o cuenta de humor y lee su sección «Quiénes somos».");
  } else if (doc.label === "disputed") {
    jc = 6; engines = anomaly ? "se_complementan" : "no_aplica";
    argument.push("Hay fuentes sólidas en los dos sentidos: se muestran ambas posiciones para que valores su calidad.");
    determinant.push(...docDet);
    recs.push("Compara la fecha, el método y la especialización de cada fuente; prioriza las fuentes primarias.");
  } else if (doc.label === "misleading" || doc.label === "outdated") {
    jc = doc.label === "misleading" ? 7 : 1;
    engines = "se_complementan";
    argument.push(doc.label === "misleading"
      ? "Tiene elementos ciertos, pero las fuentes señalan que exagera, omite contexto o lo saca de contexto."
      : "El dato fue cierto en su momento, pero la información más reciente ya no lo sostiene.");
    determinant.push(...docDet);
  } else if (doc.label === "supported") {
    if (doc.rule === 15) {
      // Conocimiento establecido documentado (no el sentido común) por una obra de referencia o un artículo.
      jc = 8; provisional = true; confidence = "media";
      engines = anomaly ? "discrepan" : m1.category === "compatible" ? "coinciden" : "se_complementan";
      title = anomaly ? "Parecía extraordinario, pero es un conocimiento documentado" : "Coincide con el conocimiento establecido";
      argument.push("Una obra de referencia o un artículo científico recoge expresamente la afirmación, con cita literal comprobada.");
      if (anomaly) argument.push(`El sentido común lo había considerado «${CATEGORY_TEXT[m1.category].toLowerCase()}»: prevalece lo documentado, porque el sentido común orienta pero no demuestra.`);
      argument.push("No hay una verificación ni una fuente primaria específicas: se considera cierto de forma provisional.");
      determinant.push(...docDet);
      recs.push("Si vas a usarlo en un trabajo, cita una fuente especializada (libro de texto, organismo científico).");
    } else if (anomaly && f.sup.length > 0) {
      jc = 3; engines = "discrepan";
      provisional = true; confidence = "media";
      argument.push(`El sentido común lo consideraba «${CATEGORY_TEXT[m1.category].toLowerCase()}», pero hay pruebas documentales sólidas de que ocurrió.`);
      argument.push("Se revisa el razonamiento inicial: lo improbable no es imposible, y las pruebas pesan más que la intuición.");
      if (m1.exceptions.length) argument.push(`Posibles explicaciones científicas: ${joinList(m1.exceptions)}.`);
      determinant.push(...docDet);
      recs.push("Al ser un hecho poco habitual, conviene confirmar los detalles con la fuente primaria o con especialistas.");
    } else if (anomaly) {
      jc = 5; engines = "discrepan";
      label = "unproven"; provisional = true; confidence = "baja";
      title = "Los análisis discrepan: se ha publicado, pero choca con lo que se sabe";
      argument.push("Hay medios que lo cuentan, pero ninguna fuente primaria lo demuestra, y el sentido común lo considera improbable.");
      recs.push("Busca la fuente original (autoridades, investigadores, imágenes con su procedencia) antes de darlo por cierto.");
    } else {
      jc = 1; engines = m1.category === "not_evaluable" ? "no_aplica" : "coinciden";
      argument.push("Las fuentes lo confirman y es coherente con el conocimiento establecido.");
      determinant.push(...docDet);
      if (f.sup.length === 0 && f.newsSupOrigins >= 2) {
        provisional = true; confidence = "baja";
        argument.push(`Lo cuentan ${f.newsSupOrigins} medios independientes, pero no se ha encontrado la fuente primaria.`);
        recs.push("Busca la fuente primaria (comunicado oficial, estudio, organismo) que citan los medios.");
      }
    }
  } else if (doc.label === "refuted") {
    jc = 1;
    engines = anomaly ? "coinciden" : m1.category === "not_evaluable" ? "no_aplica" : "se_complementan";
    argument.push(anomaly
      ? "Las fuentes lo desmienten y, además, choca con el conocimiento establecido."
      : "Era posible, pero las fuentes muestran que no es cierto tal como se cuenta.");
    determinant.push(...docDet);
  } else if (ABSTAIN.has(doc.label)) {
    if (firmScienceRefute) {
      jc = 1; engines = "se_complementan";
      label = "refuted"; provisional = false; confidence = "media";
      title = "Contradice conocimientos científicos consolidados y no hay pruebas de que ocurriera";
      argument.push(`Choca con un principio científico consolidado: ${m1.principle}`);
      argument.push(`Lo respalda${m1.backing.length === 1 ? " un artículo académico" : `n ${m1.backing.length} artículos académicos`} con cita literal comprobada, y ninguna fuente documenta el hecho.`);
      if (alternatives.length) argument.push(`Antes de descartarlo por completo, se contemplan explicaciones alternativas: ${alternatives.join(", ")}.`);
      determinant.push(...m1.backing.map((b) => `${b.source_name}: «${b.quote}»`));
    } else if (anomaly) {
      jc = 2; engines = "sin_contraste";
      label = "unproven"; provisional = true; confidence = "baja"; extraordinary = true;
      title = "Extraordinaria: pendiente de verificación";
      argument.push(`El sentido común detecta una anomalía (${CATEGORY_TEXT[m1.category].toLowerCase()}), pero no hay pruebas suficientes para declararla falsa.`);
      argument.push("Una noticia no es falsa porque parezca absurda: hace falta investigarla.");
      if (m1.exceptions.length) argument.push(`Podría ser posible si: ${joinList(m1.exceptions)}.`);
      recs.push("Busca la publicación original, fotos o vídeos con su procedencia y confirmación de autoridades o especialistas.");
    } else if (m1.category === "compatible" || m1.category === "plausible_unproven") {
      jc = 4; engines = "se_complementan";
      title = m1.category === "compatible" ? "Compatible con lo que se sabe, pero sin confirmar" : "Posible, pero no confirmada";
      argument.push("Que algo sea posible no significa que haya ocurrido: no se han encontrado pruebas documentales.");
      recs.push("Busca la fuente original y si la publican medios o instituciones independientes.");
    } else {
      jc = 0; engines = "no_aplica";
      argument.push("Ni el sentido común ni las fuentes consultadas permiten decir si es cierta.");
    }
  }

  if (alternatives.length && jc !== 3 && !(jc === 1 && label === "supported")) {
    recs.push(`Descarta explicaciones alternativas: ${alternatives.join(", ")}.`);
  }
  if (!NON_FACTUAL.has(claim.claim_type)) {
    if (f.strong.length === 0) unknowns.push("No se ha encontrado una fuente primaria que documente directamente el hecho.");
    for (const c of input.checks) {
      if (c.status === "error" || c.status === "limite") unknowns.push(`${c.service}: ${CHECK_TEXT[c.status].toLowerCase()}.`);
    }
    if (!claim.temporal_scope) unknowns.push("La afirmación no indica cuándo ocurrió.");
    // Lo que el razonamiento no puede saber (sin repetir fallos de servicios ya listados).
    unknowns.push(...m1.limitations.filter((l) => !/bases académicas|no estuvo disponible/.test(l)).slice(0, 1));
  }

  const abstained = ABSTAIN.has(label);
  // Confianza cualitativa: se justifica con las evidencias, no con un número.
  const basis: string[] = [];
  if (NON_FACTUAL.has(claim.claim_type)) basis.push("No es un hecho comprobable: no se asigna confianza sobre su veracidad.");
  else {
    if (f.strong.length) basis.push(`${f.strong.length} ${f.strong.length === 1 ? "evidencia sólida" : "evidencias sólidas"} (fuente fiable, misma afirmación, cita o dato comprobado).`);
    if (refReadings.length) basis.push(`${refReadings.length} ${refReadings.length === 1 ? "obra de referencia o artículo" : "obras de referencia o artículos"} con cita literal sobre la afirmación.`);
    if (!f.strong.length && !refReadings.length) basis.push("Ninguna fuente fiable se pronuncia sobre esta afirmación concreta.");
    if (engines === "discrepan") basis.push("Los dos análisis no coinciden: la confianza se rebaja.");
    if (provisional) basis.push("Resultado provisional: faltan fuentes primarias o es un tema sensible.");
    const failedN = input.checks.filter((c) => c.status === "error" || c.status === "limite").length;
    if (failedN) basis.push(`${failedN} ${failedN === 1 ? "servicio no respondió" : "servicios no respondieron"}: la búsqueda está incompleta.`);
  }
  const relState = relationOf(engines);
  return {
    label, title, case: jc, case_text: CASE_TEXT[jc], engines, engines_text: RELATION_TEXT[relState],
    relation: { state: relState, text: RELATION_TEXT[relState] }, confidence_basis: basis,
    argument, determinant: determinant.slice(0, 6), unknowns: [...new Set(unknowns)].slice(0, 6),
    recommendations: [...new Set(recs)], alternatives, extraordinary, abstained, provisional, confidence,
  };
}
