/**
 * Orquestación del análisis. Independiente de Cloudflare: recibe sus
 * dependencias (modelo, fetch, claves) para poder probarse sin red.
 *
 * Flujo (lo dirige el navegador, una petición por paso):
 *   1. extract(): texto → afirmaciones atómicas validadas (+ análisis del titular).
 *   2. assess(): por cada afirmación, dos motores independientes en paralelo:
 *        Motor 1 · sentido común y razonamiento científico (IA + lógica
 *                  determinista + respaldo académico y contexto enciclopédico);
 *        Motor 2 · verificación documental (verificaciones previas, estadísticas
 *                  oficiales, literatura científica y cobertura de prensa →
 *                  lector de evidencias → juez de reglas + juez IA);
 *      y Motor 3 · síntesis conjunta, que los compara sin hacer una media.
 */
import { assessSource, usableAsProof, type Reliability } from "./reliability";
import { CONCRETE_EVENT_NOTE, claimPurpose, designFits, isConcreteEvent } from "./evidence-purpose";
import { compareProposition, ESSENTIAL } from "./proposition";
import { buildExplain3, type Explain3 } from "./explain";
import { bestSentenceSpan, quoteIsLiteral, locateSpan } from "./citations";
import { combine, sanitizeLlmVerdict, AGREEMENT_TEXT, type FinalAssessment, type LlmJudgeOutcome } from "./combine";
import { DemoLlm, LlmError, type Llm } from "./llm";
import { PROMPT_VERSIONS } from "./prompts";
import { isStrong, judgeByRules, POLICY_VERSION, type Coverage, type ReadEvidence, type RulesResult } from "./rules";
import type { AssessRequest, Claim, Evidence, ExtractRequest, LlmExtraction, LlmHeadline, LlmPlausibility } from "./schemas";
import { hadHiddenContent, injectionSuspected, sanitizeText } from "./sanitize";
import { PLAIN_TEXT, TECHNICAL_NAME, type Label } from "./states";
import { comparabilityIssues,
  detectGeo,
  evaluateStatClaim,
  extractPeriods,
  interpretClaim,
  matchSeries,
  seriesFits,
  type StatComparison,
} from "./statistics";
import {
  assessEvidence, buildDocumentary, CATEGORY_TEXT, SCIENCE_REFUTE_CONFIDENCE, synthesize,
  type CheckStatus, type RelationState, type CommonSenseView, type DocumentaryView, type EvidenceAssessment, type JointView, type ServiceCheck, type TemporalView,
} from "./engines";
import { logicChecks } from "./logic";
import { buildLearn, detectTechniques, type LearnView } from "./learn";
import { searchPubMed, sensitiveDomain } from "../connectors/pubmed";
import { searchAcademic } from "../connectors/academic";
import { demoFactChecks, searchFactChecks, verifierSearchLinks } from "../connectors/factcheck";
import { triangulate, type TriangulationView } from "./triangulation";
import { HEADLINE_MARK, newsKeywords, parseGdelt, searchNews, triangulateNews } from "../connectors/gdelt";
import { claimCoverage, reviewedClaim, decideFactcheck, factcheckMatch, overlap, ratingNuance } from "./factcheck-match";
import { detectLanguage, type LanguageGuess } from "./language";
import { enforceConsistency } from "./consistency";
import { FIRM_KEYS, plainVerdict, withBasis, type PlainVerdict, type VerdictInput } from "./verdict";

/** Preferencia de fuentes para la base del veredicto: verificadores y datos oficiales primero. */
const BASIS_ORDER: Record<Evidence["kind"], number> = { factcheck: 0, statistic: 1, scientific: 2, reference: 3, news: 4 };
import { searchWikipedia } from "../connectors/wikipedia";
import { applySeriesTransform, fetchEurostat, fetchIne, observationToEvidence, pickObservations, type Observation } from "../connectors/statistics";
import type { FetchLike } from "../connectors/common";

export const PIPELINE_VERSION = "3.4.0";

export interface Deps {
  llm: Llm;
  fetchImpl: FetchLike;
  mode: "demo" | "live";
  factcheckKey?: string;
  maxClaims: number;
  /** Clave opcional de NCBI (sube el límite de PubMed de 3 a 10 peticiones/s). */
  ncbiKey?: string;
  contactEmail?: string;
  /** Clave gratuita de OpenAlex (búsqueda académica multidisciplinar). */
  openalexKey?: string;
  /** Desactiva la búsqueda en prensa (GDELT) y Wikipedia, p. ej. en pruebas. */
  disableOpenWeb?: boolean;
}

/** Compatibilidad con versiones anteriores del historial y de la interfaz. */
export type PlausibilityView = CommonSenseView;

export interface HeadlineCheck {
  headline: string;
  verdict: LlmHeadline["verdict"] | "sensationalist";
  title: string;
  explanation: string;
  exaggerations: string[];
  omissions: string[];
  body_quote: string | null;
  techniques: { name: string; why: string }[];
}

export interface ExtractResult {
  claims: Claim[];
  dropped_claims: number;
  injection_suspected: boolean;
  hidden_content_removed: boolean;
  limitations: string[];
  headline_check: HeadlineCheck | null;
  /** Idioma aproximado del texto. */
  language: LanguageGuess;
  versions: Versions;
}

export interface Versions {
  pipeline: string;
  policy: string;
  prompts: typeof PROMPT_VERSIONS;
  llm: string;
  mode: "demo" | "live";
}

function versions(deps: Deps): Versions {
  return { pipeline: PIPELINE_VERSION, policy: POLICY_VERSION, prompts: PROMPT_VERSIONS, llm: deps.llm.name, mode: deps.mode };
}

const HEADLINE_TITLE: Record<HeadlineCheck["verdict"], string> = {
  faithful: "El titular representa el contenido",
  exaggerated: "El titular exagera lo que cuenta la noticia",
  misleading: "El titular induce a una conclusión que el texto no sostiene",
  contradicts_body: "El titular contradice el cuerpo de la noticia",
  not_evaluable: "No se ha podido comparar el titular con el texto",
  sensationalist: "El titular usa recursos sensacionalistas",
};

async function checkHeadline(headline: string, text: string, deps: Deps, limitations: string[]): Promise<HeadlineCheck> {
  const h = sanitizeText(headline).slice(0, 400);
  const techniques = detectTechniques(h);
  let r: LlmHeadline | null = null;
  try {
    r = await deps.llm.checkHeadline(h, text);
  } catch (e) {
    if (e instanceof LlmError) console.log(JSON.stringify({ evt: "llm_fallback", stage: "headline", code: e.kind, detail: e.detail ?? null }));
    limitations.push("No se pudo comparar el titular con el texto mediante IA; solo se han buscado recursos sensacionalistas.");
  }
  const quote = r?.body_quote && quoteIsLiteral(r.body_quote, text) ? r.body_quote : null;
  let verdict: HeadlineCheck["verdict"] = r?.verdict ?? "not_evaluable";
  if ((verdict === "faithful" || verdict === "not_evaluable") && techniques.length > 0) verdict = "sensationalist";
  return {
    headline: h, verdict, title: HEADLINE_TITLE[verdict],
    explanation: r?.explanation || (techniques.length ? "Se han detectado recursos que buscan llamar la atención más que informar." : ""),
    exaggerations: r?.exaggerations ?? [], omissions: r?.omissions ?? [], body_quote: quote, techniques,
  };
}

/** Marcas de que se afirma un hecho (no un gusto): «es mentira», «provoca», «cura», «no supone»… */
const FACTUAL_MARKERS_RX = /(?<![\p{L}])(es (una )?mentira|es (un )?(bulo|timo|engaño|invento|fraude)|es falso|no existe|no (supone|causa|tiene|sirve|funciona)|provoca[n]?|causa[n]?|produce[n]?|cura[n]?|elimina[n]?|previene[n]?|altera[n]?|contiene[n]?|aumenta[n]?|reduce[n]?|mata[n]?|regula[n]?|fermenta[n]?)(?![\p{L}])/iu;

/**
 * Red de seguridad (3.1): una afirmación de salud o ciencia con marcas de hecho no
 * es una opinión aunque use palabras valorativas («el colesterol alto es una mentira»).
 */
/** Marcas de juicio subjetivo: sin alguna de ellas, una «opinión» suele ser un hecho mal clasificado. */
const OPINION_MARKERS_RX = /(?<![\p{L}])(creo|pienso|opino|me parece|para mí|a mi juicio|en mi opinión|debería[n]?|habría que|tendría[n]? que|ojalá|mejor(es)?|peor(es)?|precios[oa]|horribles?|desastre|vergonzos[oa]|vergüenza|maravillos[oa]|increíble|riquísim[oa]s?|encant[aóo]\p{L}*|odio|me gusta\p{L}*|no tiene alma|exagerad[oa]|injust[oa]|ridícul[oa]|lamentable|genial|fatal|bonit[oa]|fe[oa]s?|aburrid[oa]|demasiad[oa])(?![\p{L}])/iu;
/** Marcas de hecho comprobable: imágenes, documentos, cifras, logros, normas. */
const CHECKABLE_RX = /(?<![\p{L}])(foto(grafía)?|imagen|vídeo|video|audio|muestra[n]?|ha[n]? logrado|ha[n]? publicado|ha[n]? aprobado|son aplicables|entra(rá)? en vigor|se fabrica[n]?|contiene[n]?|según|investigadores|estudio|ley|reglamento|decreto|sentencia)(?![\p{L}])|\d/iu;
/** Predicción sin fuente: «el año que viene bajará un 20 %, ya lo veréis». */
const PREDICTION_RX = /(?<![\p{L}])(ya lo veréis|estoy segur[oa] de que|seguro que|el año que viene|el próximo año|dentro de \d+ años?|mañana)(?![\p{L}])/iu;
const FUTURE_VERB_RX = /(?<![\p{L}])\p{L}{3,}(rá|rán)(?![\p{L}])/iu;
const ATTRIBUTED_RX = /(?<![\p{L}])(según|prevé|prevén|anuncia|anunció|ha anunciado|publica|estima|proyecciones|previsión)(?![\p{L}])/iu;

/**
 * Red de seguridad (3.1–3.2) sobre la clasificación de la IA, que confunde a menudo
 * hechos con opiniones. No convierte nada en hecho si hay marcas claras de opinión.
 */
export function fixClaimType(type: Claim["claim_type"], text: string): Claim["claim_type"] {
  if ((type === "opinion" || type === "unverifiable") && sensitiveDomain(text) === "salud" && FACTUAL_MARKERS_RX.test(text)) return "causal";
  if (type === "opinion" && !OPINION_MARKERS_RX.test(text) && (CHECKABLE_RX.test(text) || FACTUAL_MARKERS_RX.test(text))) return "factual";
  // Una predicción sin fuente no es un dato que se pueda desmentir hoy.
  if ((type === "statistical" || type === "factual" || type === "causal") && PREDICTION_RX.test(text) && FUTURE_VERB_RX.test(text) && !ATTRIBUTED_RX.test(text)) return "prediction";
  return type;
}

/**
 * 3.4: una pregunta («¿Las vacunas tienen chips?») no se convierte en afirmación.
 * Excepción: «¿Sabías que…?», que es una forma de afirmar.
 */
export function questionType(text: string): Claim["claim_type"] | null {
  const t = text.trim();
  if (!/^¿|\?$/.test(t)) return null;
  if (/^¿\s*(sab[ií]as|sab[eé]is|sab[ií]an) que\b/i.test(t)) return null;
  return "unverifiable";
}

export async function extract(req: ExtractRequest, deps: Deps): Promise<ExtractResult> {
  const hidden = hadHiddenContent(req.text);
  const text = sanitizeText(req.text);
  const injection = injectionSuspected(text);
  const limitations: string[] = [];
  let result: LlmExtraction;
  try {
    result = await deps.llm.extractClaims(text, deps.maxClaims, req.country);
  } catch (e) {
    // Si la IA falla (clave, cuota, formato), se separan las afirmaciones con
    // reglas sencillas para no dejar a la persona sin análisis.
    // Cualquier fallo de la IA (incluida la cuota diaria agotada) degrada a reglas.
    if (!(e instanceof LlmError)) throw e;
    const code = `${e.kind}${e.status ? `_${e.status}` : ""}`;
    // Registro sin contenido: solo el tipo de fallo y rutas de campos.
    console.log(JSON.stringify({ evt: "llm_fallback", stage: "extract", code, detail: e.detail ?? null }));
    result = await new DemoLlm().extractClaims(text, deps.maxClaims);
    limitations.push(`La IA no estaba disponible para separar las afirmaciones; se ha usado un separador automático por frases. La lectura de verificaciones y el veredicto de la IA pueden faltar (código: ${code}).`);
  }
  const claims: Claim[] = [];
  let dropped = 0;
  let rescued = 0;
  let duplicates = 0;
  let meaningKept = 0;
  const preLang = detectLanguage(text);
  const foreignText = preLang.confident && preLang.code !== "es";
  for (const c of result.claims) {
    let claimText = c.claim_text;
    let span = locateSpan(c.claim_text, text);
    // El modelo no puede inventar afirmaciones: deben estar en el texto. Si la copió
    // con pequeños cambios, se usa la frase literal del texto que le corresponde (3.1).
    if (!span) {
      const near = bestSentenceSpan(c.claim_text, text);
      if (near) {
        claimText = near.text;
        span = near.span;
        rescued++;
      }
    }
    if (!span) {
      dropped++;
      continue;
    }
    if (claims.some((x) => x.span?.[0] === span[0] && x.span?.[1] === span[1])) continue;
    // 3.4: no se duplican afirmaciones equivalentes (misma proposición con otras palabras).
    if (claims.some((x) => { const o = overlap(x.claim_text, claimText); return o.ratio >= 0.9 && o.shared >= 3 && compareProposition(x.claim_text, claimText).length === 0; })) { duplicates++; continue; }
    // 3.4: la versión normalizada no puede cambiar el sentido (negación, cifras, fechas,
    // lugar, condiciones, modalidad). Si lo cambia, se usa la frase original.
    let normalized = c.normalized_claim;
    if (!foreignText) {
      const changed = compareProposition(claimText, normalized).filter((d) => d.kind !== "sujeto" && d.kind !== "alcance");
      if (changed.length) { normalized = claimText; meaningKept++; }
    }
    claims.push({
      id: `c${claims.length + 1}`,
      claim_text: claimText,
      normalized_claim: normalized,
      claim_type: questionType(claimText) ?? fixClaimType(c.claim_type, `${claimText} ${normalized}`),
      temporal_scope: c.temporal_scope ?? null,
      geographic_scope: c.geographic_scope ?? null,
      checkworthy: c.checkworthy,
      span,
    });
    if (claims.length >= deps.maxClaims) break;
  }
  // 3.1: un mensaje corto en el que la IA no copió bien ninguna afirmación se analiza
  // entero como una sola afirmación, en lugar de quedarse en «0 afirmaciones».
  const first = result.claims[0];
  if (claims.length === 0 && first && text.trim().length >= 12 && text.trim().length <= 400) {
    const whole = text.trim();
    const start = text.indexOf(whole);
    claims.push({
      id: "c1", claim_text: whole, normalized_claim: first.normalized_claim,
      claim_type: fixClaimType(first.claim_type, `${whole} ${first.normalized_claim}`),
      temporal_scope: first.temporal_scope ?? null, geographic_scope: first.geographic_scope ?? null,
      checkworthy: Math.max(first.checkworthy, 0.5), span: [start, start + whole.length],
    });
    dropped = 0;
    limitations.push("Se ha analizado el texto completo como una sola afirmación.");
  }
  if (meaningKept > 0) limitations.push(`${meaningKept === 1 ? "En una afirmación" : `En ${meaningKept} afirmaciones`}, la reformulación automática cambiaba el sentido (una negación, una cifra, una fecha, un lugar o el grado de certeza): se ha usado la frase original.`);
  if (duplicates > 0) limitations.push(`Se ${duplicates === 1 ? "ha unido una afirmación repetida" : `han unido ${duplicates} afirmaciones repetidas`} con otras palabras.`);
  if (claims.some((c) => c.claim_type === "unverifiable" && questionType(c.claim_text))) limitations.push("Una pregunta no es una afirmación: no se comprueba como si lo fuera. Si da algo por supuesto, escríbelo como afirmación para analizarlo.");
  if (rescued > 0) limitations.push(`${rescued === 1 ? "Una afirmación se ha ajustado" : `${rescued} afirmaciones se han ajustado`} a la frase literal del texto.`);
  if (dropped > 0) limitations.push(`Se descartaron ${dropped} afirmaciones propuestas por la IA que no aparecían literalmente en el texto.`);
  if (injection) limitations.push("El texto contiene frases que parecen instrucciones dirigidas a sistemas de IA; se han tratado como datos y la confianza es menor.");
  if (hidden) limitations.push("Se eliminaron caracteres invisibles u ocultos del texto antes de analizarlo.");
  if (claims.length === 0) limitations.push("No se encontraron afirmaciones comprobables en el texto.");
  const headline_check = req.headline && req.headline.trim().length >= 10 ? await checkHeadline(req.headline, text, deps, limitations) : null;
  const lang = detectLanguage(text);
  if (lang.confident && lang.code !== "es" && claims.length > 0) {
    limitations.push(`El texto está en ${lang.name}: las afirmaciones se muestran en su idioma original y traducidas al español, y se buscan verificaciones en cualquier idioma. Revisa que la traducción sea fiel.`);
  }
  return { claims, dropped_claims: dropped, injection_suspected: injection, hidden_content_removed: hidden, limitations, headline_check, language: lang, versions: versions(deps) };
}

export interface EvidenceView extends Evidence, EvidenceAssessment {
  stance: ReadEvidence["stance"];
  quote: string | null;
  quote_valid: boolean;
  same_claim: ReadEvidence["same_claim"];
  stat: StatComparison | null;
  reliability: Reliability;
  /** Parte concreta de la afirmación a la que se refiere. */
  claim_part: string | null;
  /** Qué motor la usa y para qué. */
  engine: "sentido_comun" | "documental";
  role: string;
}

export interface AssessResult {
  claim_id: string;
  /** Resultado final = conclusión conjunta (Motor 3). */
  final: Omit<FinalAssessment, "agreement"> & {
    /** Relación entre los motores 1 y 2 (estado único; agreement_text se genera a partir de él). */
    agreement: RelationState;
    /** Acuerdo interno del Motor 2 entre el juez de reglas y el juez IA. */
    judges_agreement: FinalAssessment["agreement"];
    confidence_basis: string[];
    technical: string; plain: string; agreement_text: string; doubtful: boolean; doubtful_sources: string[]; verdict: PlainVerdict;
  };
  rules: RulesResult & { policy_version: string };
  llm: LlmJudgeOutcome & { model: string };
  evidence: EvidenceView[];
  verifier_links: { name: string; url: string }[];
  limitations: string[];
  what_would_change: string;
  sensitive_domain: "salud" | "elecciones" | "derecho" | null;
  /** Motor 1 (se mantiene el nombre por compatibilidad). */
  plausibility: CommonSenseView;
  engines: { common_sense: CommonSenseView; documentary: DocumentaryView; joint: JointView };
  learn: LearnView | null;
  /** Triangulación: qué tipos de fuente se consultaron y qué dice cada uno (3.2). */
  triangulation: TriangulationView;
  /** 3.3: qué se comprobó, qué lo sostiene y qué sigue sin demostrarse. */
  explain3: Explain3;
  versions: Versions;
}

/** Tipos de afirmación a los que se aplica el razonamiento de sentido común con IA. */
const PLAUSIBILITY_TYPES = new Set(["factual", "causal", "attributed_quote", "statistical"]);
/** Tipos en los que se busca cobertura de prensa (hechos nuevos). */
const NEWS_TYPES = new Set(["factual", "causal", "attributed_quote"]);
const NON_FACTUAL_TYPES = new Set(["opinion", "prediction", "satire", "unverifiable"]);
/** Tipos en los que el Motor 2 consulta obras de referencia y literatura científica general. */
const REFERENCE_TYPES = new Set(["factual", "causal"]);
const ANOMALY_CATEGORIES = new Set(["extraordinary", "contradicts_established", "logically_impossible"]);

/** Motivo técnico breve de un fallo, sin datos de la persona (para el diagnóstico). */
export function errorDetail(e: unknown): string {
  const err = e as Error;
  if (err?.name === "AbortError" || /abort/i.test(String(err?.message))) return "El servicio tardó demasiado en responder.";
  const m = String(err?.message ?? e).replace(/https?:\/\/\S+/g, "").slice(0, 120);
  return m ? `Motivo: ${m}` : "Motivo desconocido.";
}

/**
 * Busca verificaciones con varias consultas: la afirmación normalizada en
 * español, sus palabras clave en cualquier idioma y, si no hay nada, en inglés.
 */
async function searchFactChecksMulti(claim: Claim, deps: Deps): Promise<{ items: Evidence[]; queries: string[] }> {
  const key = deps.factcheckKey!;
  const seen = new Set<string>();
  const items: Evidence[] = [];
  const queries: string[] = [];
  const add = (xs: Evidence[]) => { for (const x of xs) if (!seen.has(x.url)) { seen.add(x.url); items.push(x); } };
  queries.push(claim.normalized_claim.slice(0, 80));
  add(await searchFactChecks(claim.normalized_claim, key, deps.fetchImpl, "es"));
  const kw = newsKeywords(claim.claim_text, 5);
  if (kw.length >= 2) {
    const q = kw.join(" ");
    queries.push(q);
    try { add(await searchFactChecks(q, key, deps.fetchImpl, null)); } catch { /* la primera consulta ya cuenta */ }
  }
  if (items.length === 0) {
    try {
      const en = await deps.llm.toEnglishQuery(claim);
      if (en) { queries.push(en); add(await searchFactChecks(en, key, deps.fetchImpl, null)); }
    } catch { /* opcional */ }
  }
  return { items: items.slice(0, 8), queries };
}

/** Si una verificación publicada es claramente la misma afirmación, se usa su conclusión. */
/**
 * 3.3–3.4: controles deterministas sobre las lecturas antes de los jueces: nivel de
 * evidencia según el propósito, un artículo o una enciclopedia no verifican un
 * acontecimiento concreto y un titular de prensa sobre otro hecho no corrobora.
 */
export function applyEvidenceGuards(claim: Claim, readings: ReadEvidence[]): void {
  const purpose = claimPurpose(claim.normalized_claim || claim.claim_text);
  const concrete = isConcreteEvent(claim.claim_text, claim.temporal_scope);
  for (const r of readings) {
    if (r.evidence.kind === "scientific") r.design_fit = designFits(purpose, r.evidence.pub_types);
    // 3.4: un artículo o una enciclopedia no verifican un acontecimiento concreto.
    if (concrete && (r.evidence.kind === "scientific" || r.evidence.kind === "reference") && (r.stance === "supports" || r.stance === "contradicts")) {
      r.design_fit = { fit: false, note: CONCRETE_EVENT_NOTE };
    }
    // 3.4: un titular de prensa que habla de otro hecho (fecha, lugar, protagonista o
    // cifra) no corrobora. Si lo desmiente, se toleran la cifra y el sentido inversos.
    if (r.evidence.kind === "news" && (r.stance === "supports" || r.stance === "contradicts")) {
      const keep: ReadonlySet<string> = r.stance === "supports" ? ESSENTIAL : new Set(["fecha", "lugar", "sujeto"]);
      const diffs = compareProposition(claim.claim_text, r.evidence.title).filter((d) => keep.has(d.kind));
      if (diffs.length) { r.mismatch = diffs.map((d) => d.detail); r.match_level = "incorrecta"; r.stance = "neutral"; }
    }
  }

}

function withFactcheckRating(claim: Claim, r: ReadEvidence, llmSame: string | null): ReadEvidence {
  // 3.3–3.4: nivel de coincidencia. Si lo revisado es otro hecho, una parte o solo el
  // mismo tema, la verificación es contexto aunque la IA lectora la diera por la misma.
  if (r.evidence.kind === "factcheck") {
    const m = factcheckMatch(claim.claim_text, claim.normalized_claim, r.evidence);
    if (m.level !== "exacta" && m.level !== "sustancial") {
      const why = m.diffs.length ? m.diffs.map((x) => x.detail) : [m.level === "tematica" ? "Trata el mismo tema, pero no revisa esta afirmación." : "Solo revisa una parte de la afirmación."];
      return {
        ...r, stance: r.stance === "insufficient" ? r.stance : "neutral", same_claim: m.level === "incorrecta" || r.same_claim === "different" ? "different" : "variant",
        confidence: Math.min(r.confidence, 0.5), mismatch: why, match_level: m.level,
      };
    }
    r = { ...r, match_level: m.level };
  }
  const d = decideFactcheck(claim.claim_text, claim.normalized_claim, r.evidence, llmSame);
  if (!d) {
    // 3.2: si la IA lectora da una verificación como prueba pero la afirmación de la
    // persona no está contenida en lo que se revisó, es otra afirmación del mismo tema.
    if (r.evidence.kind === "factcheck" && (r.stance === "supports" || r.stance === "contradicts")) {
      const rev = reviewedClaim(r.evidence);
      const cov = Math.max(claimCoverage(claim.claim_text, rev), claimCoverage(claim.normalized_claim, rev));
      if (cov < 0.5) return { ...r, stance: "neutral", same_claim: "variant", confidence: Math.min(r.confidence, 0.5) };
    }
    return r;
  }
  return {
    ...r, stance: d.stance, quote: d.quote, quote_valid: true,
    same_claim: llmSame === "same" || llmSame === "variant" ? llmSame : "variant",
    confidence: Math.max(r.confidence, 0.9), decided_by: "conclusion_verificador",
  };
}

const ABSOLUTE_HEALTH_RX = /(?<![\p{L}])(elimina[n]?|cura[n]?|previene[n]?|evita[n]?|acaba[n]? con|erradica[n]?)(?![\p{L}])[^.]{0,50}(?<![\p{L}])(riesgo|cáncer|cancer|enfermedad(es)?|diabetes|covid|virus|tumor(es)?|alzhéimer|alzheimer)|(100\s?%|por completo|para siempre|definitivamente|totalmente)[^.]{0,40}(cura|elimina|previene|protege)/iu;

/**
 * Salvaguarda fija: promesas absolutas de salud («elimina el riesgo de cáncer»,
 * «cura la diabetes»). Ninguna medida aislada lo garantiza; no depende del modelo.
 */
export function healthAbsoluteGuard(claim: Claim, view: CommonSenseView): void {
  if (ABSOLUTE_HEALTH_RX.test(claim.claim_text) && !ANOMALY_CATEGORIES.has(view.category)) {
    view.category = "contradicts_established";
    view.title = CATEGORY_TEXT[view.category];
    view.confidence = Math.min(view.confidence, 0.8);
    view.contradictions = [...view.contradictions, "Ninguna medida aislada (un alimento, un remedio) elimina o cura por completo una enfermedad; las promesas absolutas son una señal típica de desinformación sanitaria."];
    if (!view.principle) view.principle = "El riesgo de enfermedades como el cáncer depende de muchos factores; ningún alimento lo elimina por sí solo.";
    if (!view.explanation) view.explanation = "Promete un efecto absoluto que no encaja con lo que se sabe en medicina.";
    if (view.evaluated_by === "no_evaluado") view.evaluated_by = "solo_reglas";
  }
}

function limitations_m1(view: CommonSenseView, n: number) {
  view.limitations.push(`Se descartaron ${n} artículo(s) académico(s) que no trataban del mismo asunto.`);
}

const statusOf = (e: unknown): CheckStatus => (/\b(429|limit)\b/i.test(String((e as Error)?.message ?? e)) ? "limite" : "error");

/** Primera(s) frase(s) literales de un extracto, como cita de contexto. */
function leadQuote(text: string, max = 300): string {
  const m = /^(.{40,}?[.!?])(\s|$)/s.exec(text);
  return (m ? m[1]! : text).slice(0, max);
}

/** Último dato disponible en la fecha de publicación (no se usan datos posteriores). */
function pickAtDate(obs: Observation[], refDate: string): Observation | null {
  const d = new Date(refDate);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  let best: Observation | null = null;
  for (const o of obs) {
    const mm = /(\d{4})(?:\D?(\d{1,2}))?/.exec(o.period);
    if (!mm) continue;
    const oy = Number(mm[1]);
    const om = mm[2] ? Number(mm[2]) : null;
    const before = om === null ? oy < y : oy < y || (oy === y && om < m);
    if (before) best = o;
  }
  return best;
}

/* ---------------- Motor 1 ---------------- */

interface Motor1Result {
  view: CommonSenseView;
  papers: Evidence[];
  paperReadings: ReadEvidence[];
  context: Evidence[];
}

async function runCommonSense(claim: Claim, deps: Deps, refDate: string | null, checks: ServiceCheck[]): Promise<Motor1Result> {
  const logic = logicChecks(claim.claim_text, refDate);
  const view: CommonSenseView = {
    category: "not_evaluable", title: CATEGORY_TEXT.not_evaluable, explanation: "", principle: "", domains: [],
    contradictions: logic.map((l) => l.detail), exceptions: [], alternative_explanations: [], limitations: [], logic_issues: logic,
    satire_suspected: false, confidence: 0.5, backing: [], context: [], databases: [], searched: false, evaluated_by: "no_evaluado",
  };
  const out: Motor1Result = { view, papers: [], paperReadings: [], context: [] };
  if (NON_FACTUAL_TYPES.has(claim.claim_type)) {
    view.explanation = "Es una opinión, una predicción, humor o algo demasiado general: el sentido común científico no decide si es verdadera.";
    checks.push({ service: "IA de sentido común", status: "no_aplica" });
    return out;
  }
  let p: LlmPlausibility | null = null;
  if (PLAUSIBILITY_TYPES.has(claim.claim_type)) {
    try {
      p = await deps.llm.assessPlausibility(claim);
      checks.push({ service: "IA de sentido común", status: "con_resultados" });
    } catch (e) {
      if (e instanceof LlmError) console.log(JSON.stringify({ evt: "llm_fallback", stage: "plausibility", code: e.kind, detail: e.detail ?? null }));
      checks.push({ service: "IA de sentido común", status: e instanceof LlmError && e.kind === "quota" ? "limite" : "error" });
      view.limitations.push("La IA de sentido común no estuvo disponible: solo se han aplicado comprobaciones lógicas automáticas.");
    }
  }
  if (p) {
    Object.assign(view, {
      category: p.category, explanation: p.explanation, principle: p.principle, domains: p.domains,
      contradictions: [...view.contradictions, ...p.contradictions], exceptions: p.exceptions,
      alternative_explanations: p.alternative_explanations, satire_suspected: p.satire_suspected, confidence: p.confidence,
      evaluated_by: "ia_y_reglas",
    });
    if (p.limitations) view.limitations.push(p.limitations);
    // Salvaguardas frente a excesos del modelo:
    // - Las cifras concretas las decide la verificación documental con datos oficiales.
    if (claim.claim_type === "statistical" && logic.length === 0 && ANOMALY_CATEGORIES.has(view.category)) {
      view.category = "not_evaluable";
      view.explanation = "Las cifras concretas no se pueden juzgar con conocimientos generales: las comprueba la verificación documental con datos oficiales.";
      view.alternative_explanations = [];
    }
    // - «Lógicamente imposible» exige una contradicción concreta.
    if (view.category === "logically_impossible" && logic.length === 0 && p.contradictions.length === 0) view.category = "extraordinary";
  }
  healthAbsoluteGuard(claim, view);
  if (!p && logic.length) {
    view.evaluated_by = "solo_reglas";
  }
  // La lógica determinista prevalece: fechas imposibles o partes que superan el total.
  if (logic.length && view.category !== "contradicts_established") {
    view.category = "logically_impossible";
    if (!view.explanation) view.explanation = "Contiene una incoherencia lógica o numérica. Puede ser una errata, pero tal como está escrito no puede ser cierto.";
    view.domains = [...new Set([...view.domains, "logica" as const])];
  }
  view.title = CATEGORY_TEXT[view.category];

  // Respaldo académico del principio o de sus excepciones (OpenAlex → Europe PMC).
  const anomaly = view.category === "extraordinary" || view.category === "contradicts_established";
  if (anomaly && p?.principle && p.query_en) {
    try {
      const academic = await searchAcademic(p.query_en, deps.fetchImpl, { openalexKey: deps.openalexKey, email: deps.contactEmail, max: 3 });
      view.databases = academic.sources;
      for (const f of academic.failed) checks.push({ service: f, status: "error" });
      if (academic.sources.length === 0) throw new Error("academic_unavailable");
      view.searched = true;
      checks.push({ service: `Bases académicas (${academic.sources.join(", ")})`, status: academic.papers.length ? "con_resultados" : "sin_resultados" });
      const relevant = academic.papers.filter((e) => overlap(p.query_en, `${e.title} ${e.fragment}`).shared >= 2);
      if (relevant.length < academic.papers.length) limitations_m1(view, academic.papers.length - relevant.length);
      academic.papers = relevant;
      if (academic.papers.length) {
        out.papers = academic.papers;
        const principleClaim: Claim = { ...claim, claim_text: p.principle, normalized_claim: p.principle };
        const read = await deps.llm.readEvidence(principleClaim, academic.papers);
        for (const e of academic.papers) {
          const r = read.readings.find((x) => x.evidence_id === e.id);
          const quoteValid = !!r?.quote && quoteIsLiteral(r.quote, e.fragment);
          const backs = !!r && r.stance === "supports" && quoteValid && r.same_claim !== "different" && usableAsProof(e);
          if (backs) view.backing.push({ evidence_id: e.id, source_name: e.source_name, title: e.title, url: e.url, quote: r!.quote! });
          out.paperReadings.push({ evidence: e, stance: "neutral", quote: quoteValid ? r!.quote : null, quote_valid: quoteValid, same_claim: "not_applicable", confidence: r?.confidence ?? 0, stat: null });
        }
      }
    } catch (e) {
      if (e instanceof LlmError) console.log(JSON.stringify({ evt: "llm_fallback", stage: "principle", code: e.kind, detail: e.detail ?? null }));
      view.limitations.push("No se pudo completar la búsqueda en bases académicas (OpenAlex y Europe PMC).");
    }
  }
  // Contexto enciclopédico (Wikipedia) para fenómenos raros o excepciones.
  if (p?.context_topic_es && !deps.disableOpenWeb && deps.mode === "live") {
    try {
      const found = await searchWikipedia(p.context_topic_es, deps.fetchImpl, 3);
      // Solo se muestra el contexto que trata del mismo asunto (evita «Pulpo a la gallega» para un dato de biología).
      const ctx = found.filter((e) => overlap(`${claim.claim_text} ${claim.normalized_claim} ${p.context_topic_es}`, `${e.title} ${e.fragment}`).shared >= 2).slice(0, 2);
      checks.push({ service: "Wikipedia (contexto)", status: ctx.length ? "con_resultados" : "sin_resultados", detail: found.length > ctx.length ? `${found.length - ctx.length} resultado(s) descartados por no tratar del mismo asunto.` : undefined });
      out.context = ctx;
      view.context = ctx.map((e) => ({ source_name: e.source_name, title: e.title, url: e.url, quote: leadQuote(e.fragment) }));
    } catch (e) {
      checks.push({ service: "Wikipedia (contexto)", status: statusOf(e) });
    }
  }
  return out;
}

/* ---------------- Motor 2 ---------------- */

export async function assess(req: AssessRequest, deps: Deps): Promise<AssessResult> {
  const limitations: string[] = [];
  const m1Checks: ServiceCheck[] = [];
  const refDate = req.reference_date ?? (req.context?.published_at ? req.context.published_at.slice(0, 10) : null);
  // Si la extracción la dio por «no comprobable», el Motor 1 decide si en realidad
  // describe un hecho (p. ej., algo extraordinario): en ese caso se investiga como tal.
  let claim = req.claim;
  let preM1: Motor1Result | null = null;
  if (claim.claim_type === "unverifiable") {
    const asFact: Claim = { ...claim, claim_type: "factual", checkworthy: Math.max(claim.checkworthy, 0.5) };
    const probe: ServiceCheck[] = [];
    const r = await runCommonSense(asFact, deps, refDate, probe);
    if (r.view.category !== "not_evaluable") {
      claim = asFact;
      preM1 = r;
      m1Checks.push(...probe);
      limitations.push("La afirmación se había clasificado como no comprobable, pero el análisis de sentido común indica que describe un hecho; se ha investigado como tal.");
    }
  }
  const evidence: Evidence[] = [];
  const checks: ServiceCheck[] = [];
  const coverage: Coverage = { factcheck_ok: false, statistics_applicable: false, statistics_ok: false };
  const statByEvidence = new Map<string, { stat: StatComparison; role: "claimed_period" | "latest" }>();
  const extraReadings: ReadEvidence[] = [];
  const searchText = `${claim.normalized_claim} ${claim.claim_text}`;
  const domain = sensitiveDomain(searchText);
  const nonFactual = NON_FACTUAL_TYPES.has(claim.claim_type);
  const temporal: TemporalView = {
    event_period: claim.temporal_scope ?? null, published_at: req.context?.published_at ?? req.reference_date ?? null,
    modified_at: req.context?.modified_at ?? null, data_period: null, current_period: null, at_publication: null, current: null, note: null,
  };

  const documentaryRetrieval = async () => {
    if (nonFactual) {
      checks.push({ service: "Búsqueda documental", status: "no_aplica", detail: "No es una afirmación de hecho." });
      return;
    }
    // 1. Verificaciones previas (Google Fact Check Tools: los mismos datos que Fact Check Explorer).
    try {
      if (deps.mode === "demo") {
        const r = await demoFactChecks(searchText);
        evidence.push(...r);
        coverage.factcheck_ok = true;
        checks.push({ service: "Verificaciones publicadas (demostración)", status: r.length ? "con_resultados" : "sin_resultados" });
      } else if (deps.factcheckKey) {
        const r = await searchFactChecksMulti(claim, deps);
        evidence.push(...r.items);
        coverage.factcheck_ok = true;
        checks.push({ service: "Google Fact Check Tools", status: r.items.length ? "con_resultados" : "sin_resultados", detail: `Búsquedas: ${r.queries.join(" · ")}` });
      } else {
        checks.push({ service: "Google Fact Check Tools", status: "no_ejecutada", detail: "Sin clave configurada." });
        limitations.push("La búsqueda automática de verificaciones previas no está configurada; usa los enlaces a los verificadores.");
      }
    } catch (e) {
      checks.push({ service: "Google Fact Check Tools", status: statusOf(e) });
      limitations.push("No se pudo consultar la base de verificaciones previas.");
    }

    // 2. Literatura científica (salud): PubMed.
    if (domain === "salud") {
      coverage.science_applicable = true;
      try {
        const q = await deps.llm.toEnglishQuery(claim);
        if (q) {
          const papers = await searchPubMed(q, deps.fetchImpl, { apiKey: deps.ncbiKey, email: deps.contactEmail, max: 3 });
          evidence.push(...papers);
          coverage.science_ok = true;
          checks.push({ service: "PubMed", status: papers.length ? "con_resultados" : "sin_resultados" });
          if (papers.some((p) => p.rating === "Publicación retractada")) limitations.push("Uno de los artículos encontrados está retractado: se muestra, pero no cuenta como evidencia.");
        } else {
          coverage.science_applicable = false;
          checks.push({ service: "PubMed", status: "no_ejecutada", detail: "Requiere la IA real para traducir la consulta." });
          limitations.push("La búsqueda en literatura científica requiere el modo con IA real; no se ha consultado PubMed.");
        }
      } catch (e) {
        checks.push({ service: "PubMed", status: statusOf(e) });
        limitations.push("No se pudo consultar PubMed.");
      }
    }

    // 3. Estadísticas oficiales, con comprobación temporal.
    const periods = extractPeriods(claim.claim_text);
    const geo = detectGeo(searchText, req.country);
    const measure = interpretClaim(claim.claim_text);
    const series = matchSeries(searchText, geo, periods.target).filter((s) => seriesFits(s, measure)).slice(0, 2);
    coverage.statistics_applicable = series.length > 0;
    if (measure.kind === "none" && matchSeries(searchText, geo, periods.target).length > 0) limitations.push(measure.reason);
    for (const s of series) {
      const name = `${s.provider} (${s.indicator})`;
      try {
        const raw = s.provider === "INE" ? await fetchIne(s, deps.fetchImpl) : await fetchEurostat(s, geo, deps.fetchImpl);
        const obs = applySeriesTransform(raw, s);
        coverage.statistics_ok = true;
        // Sin fecha en la afirmación pero con fecha de publicación: se compara con
        // el dato disponible entonces (no se desmiente con datos posteriores).
        const atPub = !periods.target && !periods.sinceOnly && refDate ? pickAtDate(obs, refDate) : null;
        let picked = pickObservations(obs, s, periods.sinceOnly ? null : periods.target, periods.base);
        if (atPub) {
          const i = obs.indexOf(atPub);
          picked = { target: atPub, base: i > 0 ? obs[i - 1]! : null, role: "claimed_period" };
        }
        if (!picked) {
          checks.push({ service: name, status: "sin_resultados", detail: "Sin dato para el periodo indicado." });
          limitations.push(`${s.provider} todavía no tiene dato de «${s.indicator}» para el periodo indicado.`);
          continue;
        }
        checks.push({ service: name, status: "con_resultados" });
        const ev = await observationToEvidence(s, geo, picked, obs);
        evidence.push(ev);
        // 3.3: antes de comparar, ¿es el mismo indicador, territorio, población y frecuencia?
        const issues = comparabilityIssues(claim.claim_text, s, periods.target);
        const evaluated = evaluateStatClaim(measure, s, { value: picked.target.value, label: picked.target.periodLabel },
          picked.base ? { value: picked.base.value, label: picked.base.periodLabel } : null);
        const stat = issues.length
          ? { ...evaluated, verdict: "not_comparable" as const, explanation: `No es comparable: ${issues.join(" ")} El dato oficial se muestra solo como contexto.` }
          : evaluated;
        if (issues.length) limitations.push(`Dato oficial no comparable con la afirmación: ${issues.join(" ")}`);
        // 3.4: un dato provisional puede revisarse; se dice siempre que se use.
        if (!issues.length && picked.target.flags && /p/.test(picked.target.flags) && stat.verdict !== "not_comparable") {
          limitations.push(`El dato oficial de ${picked.target.periodLabel} es provisional: ${s.provider} puede revisarlo.`);
        }
        statByEvidence.set(ev.id, { stat, role: picked.role });
        temporal.data_period = picked.target.periodLabel;
        const latest = obs[obs.length - 1]!;
        temporal.current_period = latest.periodLabel;
        if (picked.role === "latest") {
          limitations.push(`La afirmación no indica fecha; se ha comparado con el último dato disponible (${picked.target.periodLabel}).`);
        } else if (latest !== picked.target) {
          const li = obs.indexOf(latest);
          const cur = evaluateStatClaim(measure, s, { value: latest.value, label: latest.periodLabel }, li > 0 ? { value: obs[li - 1]!.value, label: obs[li - 1]!.periodLabel } : null);
          temporal.at_publication = `${picked.target.periodLabel}: ${stat.explanation}`;
          temporal.current = `${latest.periodLabel}: ${cur.explanation}`;
          // Solo si la afirmación habla en presente (sin fecha) y fue cierta al publicarse,
          // el dato actual puede mostrar que ya no está vigente.
          if (atPub && stat.verdict === "matches" && cur.verdict === "does_not_match") {
            const curEv = await observationToEvidence(s, geo, { target: latest, base: li > 0 ? obs[li - 1]! : null, role: "latest" }, obs);
            evidence.push(curEv);
            statByEvidence.set(curEv.id, { stat: cur, role: "latest" });
          }
          temporal.note = atPub
            ? `Se ha comparado con el dato disponible al publicarse (${picked.target.periodLabel}); el dato actual (${latest.periodLabel}) se muestra aparte para saber si sigue vigente.`
            : `La afirmación se refiere a ${picked.target.periodLabel}: los datos posteriores no se usan para desmentirla.`;
        }
        if (s.note) limitations.push(s.note);
      } catch (e) {
        checks.push({ service: name, status: statusOf(e) });
        limitations.push(`No se pudo consultar ${s.provider} (${s.indicator}).`);
      }
    }

    // 4. Cobertura de prensa mundial (GDELT): para hechos nuevos o poco habituales.
    if (NEWS_TYPES.has(claim.claim_type) && !coverage.statistics_applicable) {
      if (deps.disableOpenWeb || deps.mode !== "live") {
        checks.push({ service: "Prensa mundial (GDELT)", status: "no_ejecutada", detail: deps.mode !== "live" ? "Modo demostración." : "Desactivada." });
      } else {
        try {
          const kw = newsKeywords(claim.claim_text);
          // v2.12: si el navegador ya consultó GDELT (con su propia dirección, sin el
          // límite compartido de los servidores), se usan esos titulares.
          const fromBrowser = Array.isArray(req.news_hint);
          const news = triangulateNews(fromBrowser ? parseGdelt({ articles: req.news_hint }, 8) : await searchNews(kw, deps.fetchImpl, { max: 8 }));
          const headlines = news.filter((e) => e.kind === "factcheck");
          if (headlines.length) {
            coverage.factcheck_ok = true;
            checks.push({ service: "Verificadores (búsqueda directa de titulares)", status: "con_resultados", detail: headlines.map((e) => e.source_name).join(", ") });
          }
          coverage.news_ok = kw.length >= 2 || fromBrowser;
          evidence.push(...news);
          const how = fromBrowser ? "Consulta hecha desde tu navegador. " : "";
          checks.push({ service: "Prensa mundial (GDELT)", status: kw.length < 2 && !fromBrowser ? "no_ejecutada" : news.length ? "con_resultados" : "sin_resultados", detail: kw.length ? `${how}Búsqueda: ${kw.join(" ")}` : fromBrowser ? how.trim() : "Pocas palabras clave." });
        } catch (e) {
          checks.push({ service: "Prensa mundial (GDELT)", status: statusOf(e), detail: errorDetail(e) });
          limitations.push("No se pudo consultar la cobertura de prensa (GDELT).");
        }
      }
    } else {
      checks.push({ service: "Prensa mundial (GDELT)", status: "no_aplica" });
    }

    // 5. Conocimiento de referencia y literatura científica general (v2.6): para que un
    //    dato establecido pueda confirmarse o desmentirse con fuentes, aunque ningún
    //    verificador lo haya revisado. Solo hechos generales; la salud va por PubMed.
    if (REFERENCE_TYPES.has(claim.claim_type) && !coverage.statistics_applicable && domain !== "salud") {
      if (deps.disableOpenWeb || deps.mode !== "live") {
        checks.push({ service: "Obras de referencia (Wikipedia)", status: "no_ejecutada", detail: deps.mode !== "live" ? "Modo demostración." : "Desactivada." });
      } else {
        const about = `${claim.claim_text} ${claim.normalized_claim}`;
        try {
          const kw = newsKeywords(claim.normalized_claim, 4);
          const found = kw.length >= 2 ? await searchWikipedia(kw.join(" "), deps.fetchImpl, 3) : [];
          const rel = found.filter((e) => overlap(about, `${e.title} ${e.fragment}`).shared >= 2).slice(0, 2);
          coverage.reference_ok = kw.length >= 2;
          evidence.push(...rel);
          checks.push({ service: "Obras de referencia (Wikipedia)", status: kw.length < 2 ? "no_ejecutada" : rel.length ? "con_resultados" : "sin_resultados",
            detail: found.length > rel.length ? `${found.length - rel.length} resultado(s) descartados por no tratar de la afirmación.` : undefined });
        } catch (e) {
          checks.push({ service: "Obras de referencia (Wikipedia)", status: statusOf(e), detail: errorDetail(e) });
        }
        try {
          const q = await deps.llm.toEnglishQuery(claim);
          if (q) {
            const academic = await searchAcademic(q, deps.fetchImpl, { openalexKey: deps.openalexKey, email: deps.contactEmail, max: 3 });
            for (const f of academic.failed) checks.push({ service: f, status: "error" });
            if (academic.sources.length) {
              coverage.reference_ok = true;
              const rel = academic.papers.filter((e) => overlap(q, `${e.title} ${e.fragment}`).shared >= 2);
              evidence.push(...rel);
              checks.push({ service: `Literatura científica (${academic.sources.join(", ")})`, status: rel.length ? "con_resultados" : "sin_resultados",
                detail: academic.papers.length > rel.length ? `${academic.papers.length - rel.length} artículo(s) descartados por no tratar de la afirmación.` : undefined });
            }
          }
        } catch (e) {
          checks.push({ service: "Literatura científica (OpenAlex, Europe PMC)", status: statusOf(e), detail: errorDetail(e) });
        }
      }
    }
  };

  // Los motores 1 y 2 trabajan en paralelo y sin ver el resultado del otro.
  const [m1] = await Promise.all([preM1 ? Promise.resolve(preM1) : runCommonSense(claim, deps, refDate, m1Checks), documentaryRetrieval()]);

  // Lectura de evidencias: las estadísticas las decide el código; el resto lo
  // lee la IA con cita literal obligatoria.
  const readings: ReadEvidence[] = [];
  for (const e of evidence) {
    const st = statByEvidence.get(e.id);
    if (e.kind === "statistic" && st) {
      readings.push({
        evidence: e, stance: st.stat.verdict === "matches" ? "supports" : st.stat.verdict === "does_not_match" ? "contradicts" : "neutral",
        quote: e.fragment, quote_valid: true, same_claim: "not_applicable", confidence: 1, stat: st.stat, stat_role: st.role,
      });
    }
  }
  const toRead = evidence.filter((e) => e.kind === "factcheck" || e.kind === "scientific" || e.kind === "news" || e.kind === "reference");
  if (toRead.length > 0) {
    try {
      const read = await deps.llm.readEvidence(claim, toRead);
      checks.push({ service: "IA lectora de evidencias", status: "con_resultados" });
      for (const e of toRead) {
        const r = read.readings.find((x) => x.evidence_id === e.id);
        const quoteValid = !!r?.quote && quoteIsLiteral(r.quote, e.fragment);
        readings.push(withFactcheckRating(claim, {
          evidence: e, stance: r ? (r.same_claim === "different" ? "neutral" : r.stance) : "insufficient",
          quote: quoteValid ? r!.quote : null, quote_valid: quoteValid, same_claim: r?.same_claim ?? "different", confidence: r?.confidence ?? 0, stat: null,
          claim_part: r?.claim_part ?? null,
        }, r?.same_claim ?? null));
      }
    } catch (e) {
      if (e instanceof LlmError) console.log(JSON.stringify({ evt: "llm_fallback", stage: "read", code: e.kind, detail: e.detail ?? null }));
      checks.push({ service: "IA lectora de evidencias", status: e instanceof LlmError && e.kind === "quota" ? "limite" : "error" });
      limitations.push("La IA no pudo leer las evidencias; se muestran sin interpretar.");
      for (const e of toRead) readings.push(withFactcheckRating(claim, { evidence: e, stance: "insufficient", quote: null, quote_valid: false, same_claim: "different", confidence: 0, stat: null }, null));
    }
  }

  // 3.3: el nivel de evidencia depende de lo que se quiere probar.
  applyEvidenceGuards(claim, readings);

  // Juez A (reglas) y juez B (IA), solo con evidencias documentales.
  coverage.failed = [...new Set([...m1Checks, ...checks].filter((c) => c.status === "error" || c.status === "limite").map((c) => c.service))];
  const rules = judgeByRules(claim, readings, coverage, { category: "not_applicable", confidence: 0, principle: "", backing: 0, sensitive: !!domain, health: domain === "salud" });
  let verdict = null;
  if (!nonFactual) {
    try {
      verdict = await deps.llm.judge(claim, evidence.map((e) => ({ evidence: e, stat: statByEvidence.get(e.id)?.stat ?? null })));
      checks.push({ service: "IA de verificación (segundo juez)", status: "con_resultados" });
    } catch (e) {
      if (e instanceof LlmError) console.log(JSON.stringify({ evt: "llm_fallback", stage: "judge", code: e.kind, detail: e.detail ?? null }));
      checks.push({ service: "IA de verificación (segundo juez)", status: e instanceof LlmError && e.kind === "quota" ? "limite" : "error" });
      limitations.push("La segunda verificación (IA) no estuvo disponible; el resultado documental se basa solo en reglas.");
    }
  }
  const llm = sanitizeLlmVerdict(verdict, evidence, readings, rules);
  if (llm.dropped_citations.length > 0) limitations.push("Se descartaron citas de la IA que no correspondían a evidencias recuperadas.");
  const doc = combine(rules, llm, readings);
  // 3.2: si lo único sólido son titulares de verificadores (no su conclusión publicada), es provisional.
  const strongNow = readings.filter(isStrong);
  const onlyHeadlines = strongNow.length > 0 && strongNow.every((r) => r.evidence.kind === "factcheck" && (r.evidence.rating ?? "").includes(HEADLINE_MARK));
  const docProvisional = doc.provisional || rules.rule === 14 || rules.rule === 15 || (!!domain && !nonFactual) || onlyHeadlines;
  const documentary = buildDocumentary({
    label: doc.label, provisional: docProvisional, agreementText: AGREEMENT_TEXT[doc.agreement], confidence: doc.confidence,
    readings, checks, searchLimitations: [...limitations], temporal: nonFactual ? null : temporal,
  });

  // Motor 3: síntesis.
  const joint = synthesize({ claim, m1: m1.view, doc: { label: doc.label, provisional: docProvisional, confidence: doc.confidence, rule: rules.rule }, readings, checks: [...m1Checks, ...checks] });
  // Coherencia interna: el veredicto debe estar respaldado y los textos deben salir del estado real.
  const scienceBacked = m1.view.category === "contradicts_established" && m1.view.backing.length > 0 && m1.view.confidence >= SCIENCE_REFUTE_CONFIDENCE;
  const consistency = enforceConsistency({ joint, readings, docRule: rules.rule, scienceBacked });
  if (consistency.fixes.length) console.log(JSON.stringify({ evt: "consistency_fix", fixes: consistency.fixes }));
  // Contenido visual: una verificación de la misma afirmación no demuestra que sea el MISMO vídeo o imagen.
  if (/\b(v[ií]deo|foto(graf[ií]a)?|imagen|captura|grabaci[oó]n)\b/i.test(claim.claim_text)
    && readings.some((r) => r.evidence.kind === "factcheck" && (r.stance === "supports" || r.stance === "contradicts"))) {
    limitations.push("La afirmación se refiere a un vídeo o una imagen: compara el que tienes con el que analiza la verificación. Que traten de lo mismo no demuestra que sea el mismo archivo.");
  }
  const sensitive = !!domain && !nonFactual;
  const doubtfulSources = [...new Set(readings.filter((r) => (r.stance === "supports" || r.stance === "contradicts") && !usableAsProof(r.evidence)).map((r) => r.evidence.source_name))];
  const notFirm = joint.provisional || joint.label === "insufficient" || joint.label === "unproven";
  const doubtful = doubtfulSources.length > 0 && notFirm && !nonFactual;
  if (doubtful) limitations.push(`Fuentes que no cuentan como prueba (dudosas, no evaluadas o estudios de bajo nivel): ${doubtfulSources.join(", ")}. Contrasta con verificadores reconocidos o fuentes oficiales.`);
  if (sensitive) {
    joint.provisional = true;
    limitations.push(
      domain === "salud"
        ? "Tema de salud: VER-ÍA no da consejo médico. Consulta a profesionales sanitarios y fuentes oficiales (Ministerio de Sanidad, OMS)."
        : domain === "elecciones"
          ? "Tema electoral: consulta la información oficial de la Junta Electoral Central y del Ministerio del Interior."
          : "Tema jurídico: consulta el texto oficial de la norma (BOE) o a un profesional del derecho.",
    );
  }
  for (const l of m1.view.limitations) if (!limitations.includes(l)) limitations.push(l);
  if (m1.view.category === "extraordinary" && joint.case === 2) limitations.push(`Sentido común: ${m1.view.title.toLowerCase()}. Busca la fuente original antes de creerlo o compartirlo.`);

  const toView = (r: ReadEvidence, engine: EvidenceView["engine"], role: string): EvidenceView => ({
    ...r.evidence, ...assessEvidence(r), stance: r.stance, quote: r.quote, quote_valid: r.quote_valid, same_claim: r.same_claim, stat: r.stat,
    reliability: assessSource(r.evidence), engine, role, claim_part: r.claim_part ?? null,
  });
  const backingIds = new Set(m1.view.backing.map((b) => b.evidence_id));
  const evidenceViews: EvidenceView[] = [
    ...readings.map((r) => toView(r, "documental", r.stance === "supports" ? "Apoya la afirmación" : r.stance === "contradicts" ? "Contradice la afirmación" : "No se pronuncia")),
    ...m1.paperReadings.map((r) => toView(r, "sentido_comun", backingIds.has(r.evidence.id) ? "Respalda el principio científico (cita comprobada)" : "Consultado para el principio científico; no lo respalda con cita")),
    ...m1.context.map((e) => toView({ evidence: e, stance: "neutral", quote: leadQuote(e.fragment), quote_valid: true, same_claim: "not_applicable", confidence: 0, stat: null }, "sentido_comun", "Contexto complementario")),
  ];
  const kinds = new Set(evidence.map((e) => e.kind));
  const strongAgainst = readings.filter((r) => isStrong(r) && r.stance === "contradicts");
  const refutedBy: VerdictInput["refutedBy"] = strongAgainst.some((r) => r.evidence.kind === "factcheck")
    ? "factcheck"
    : strongAgainst.some((r) => r.evidence.kind === "statistic") ? "statistic"
    : joint.label === "refuted" && doc.label !== "refuted" ? "science"
    : rules.rule === 15 ? "reference" : "other";
  const triangulation = triangulate(readings, [...m1Checks, ...checks]);
  if (!nonFactual && triangulation.direction === "dividida") {
    joint.provisional = true;
    limitations.push(triangulation.summary);
  }
  const plain = plainVerdict({
    label: joint.label, provisional: doubtful ? false : joint.provisional, refutedBy,
    extraordinary: joint.extraordinary, sensitive,
    nuance: joint.label === "misleading"
      ? ratingNuance(readings.find((r) => isStrong(r) && r.evidence.kind === "factcheck" && ratingNuance(r.evidence.rating))?.evidence.rating)
      : null,
  });
  // Base del veredicto: la fuente más sólida en el sentido del veredicto, con enlace.
  const strongFor = (stance: "supports" | "contradicts") => readings
    .filter((r) => isStrong(r) && r.stance === stance)
    .sort((a, b) => BASIS_ORDER[a.evidence.kind] - BASIS_ORDER[b.evidence.kind]);
  const backingEvidence = m1.paperReadings.filter((r) => backingIds.has(r.evidence.id)).map((r) => r.evidence);
  const basisSource = plain.key === "verdadero"
    ? strongFor("supports")[0]?.evidence
    : plain.key === "bulo" || plain.key === "falso"
      ? strongFor("contradicts")[0]?.evidence ?? (refutedBy === "science" ? backingEvidence[0] : undefined)
        // 3.3: nunca se muestra como base una fuente de contexto, no evaluada o de otra proposición.
        ?? readings.find((r) => r.stance === "contradicts" && r.evidence.kind !== "news" && usableAsProof(r.evidence) && !r.mismatch?.length && r.design_fit?.fit !== false)?.evidence
      : FIRM_KEYS.has(plain.key)
        ? readings.find((r) => isStrong(r) && r.evidence.kind === "factcheck")?.evidence ?? strongFor("contradicts")[0]?.evidence ?? strongFor("supports")[0]?.evidence
        : undefined;
  const verdictWithBasis = withBasis(plain, basisSource ?? null);

  const confidenceNote = "Grado de confianza cualitativo (alto, medio o bajo): no es una probabilidad de veracidad. Todavía no está calibrado con casos revisados por verificadores profesionales; los valores numéricos internos de la IA no se muestran como probabilidades.";

  // 3.4: coherencia final entre provisionalidad y certeza (algunas marcas de provisional
  // se añaden después de la validación de coherencia).
  if ((joint.provisional || verdictWithBasis.provisional) && joint.confidence === "alta") joint.confidence = "media";
  const explain3 = buildExplain3({
    claim, readings, label: joint.label, provisional: doubtful ? false : joint.provisional || !!verdictWithBasis.provisional,
    nonFactual, headlineOnly: onlyHeadlines,
  });

  return {
    claim_id: claim.id,
    explain3,
    final: {
      label: joint.label,
      provisional: doubtful ? false : joint.provisional,
      agreement: joint.relation.state,
      judges_agreement: doc.agreement,
      confidence: joint.confidence,
      confidence_basis: joint.confidence_basis,
      confidence_note: sensitive ? `${confidenceNote} Tema sensible (${domain}): el resultado es siempre provisional y debe revisarlo una persona experta.` : confidenceNote,
      doubtful,
      doubtful_sources: doubtful ? doubtfulSources : [],
      technical: TECHNICAL_NAME[joint.label],
      plain: joint.title,
      agreement_text: joint.engines_text,
      verdict: verdictWithBasis,
    },
    rules: { ...rules, policy_version: POLICY_VERSION },
    llm: { ...llm, model: deps.llm.name },
    evidence: evidenceViews,
    verifier_links: nonFactual ? [] : verifierSearchLinks(claim.normalized_claim),
    limitations,
    what_would_change: llm.what_would_change || defaultWhatWouldChange(joint.label, coverage),
    sensitive_domain: domain,
    plausibility: m1.view,
    engines: { common_sense: m1.view, documentary: { ...documentary, checks: [...m1Checks, ...checks] }, joint },
    learn: nonFactual ? null : buildLearn(claim, m1.view, joint, kinds),
    triangulation,
    versions: versions(deps),
  };
}

function defaultWhatWouldChange(label: Label, coverage: Coverage): string {
  if (label === "insufficient" && !coverage.statistics_applicable) {
    return "Una fuente oficial sobre este tema o una verificación previa publicada por un verificador profesional.";
  }
  if (label === "unproven") return "Un dato oficial del periodo y territorio exactos de la afirmación.";
  return "Nuevos datos oficiales o una revisión de los ya publicados.";
}
