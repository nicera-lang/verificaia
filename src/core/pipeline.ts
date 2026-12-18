/**
 * Orquestación del análisis. Independiente de Cloudflare: recibe sus
 * dependencias (modelo, fetch, claves) para poder probarse sin red.
 *
 * Flujo (lo dirige el navegador, una petición por paso):
 *   1. extract(): texto → afirmaciones atómicas validadas.
 *   2. assess(): por cada afirmación → verificaciones previas + estadísticas
 *      → lector de evidencias → juez de reglas + juez LLM → combinación.
 */
import { assessSource, isDoubtful, type Reliability } from "./reliability";
import { quoteIsLiteral, locateSpan } from "./citations";
import { combine, sanitizeLlmVerdict, AGREEMENT_TEXT, type FinalAssessment, type LlmJudgeOutcome } from "./combine";
import { DemoLlm, LlmError, type Llm } from "./llm";
import { PROMPT_VERSIONS } from "./prompts";
import { judgeByRules, POLICY_VERSION, type Coverage, type ReadEvidence, type RulesResult } from "./rules";
import type { AssessRequest, Claim, Evidence, ExtractRequest, LlmExtraction } from "./schemas";
import { hadHiddenContent, injectionSuspected, sanitizeText } from "./sanitize";
import { PLAIN_TEXT, TECHNICAL_NAME, type Label } from "./states";
import {
  detectGeo,
  evaluateStatClaim,
  extractPeriods,
  interpretClaim,
  matchSeries,
  seriesFits,
  type StatComparison,
} from "./statistics";
import { searchPubMed, sensitiveDomain } from "../connectors/pubmed";
import { demoFactChecks, searchFactChecks, verifierSearchLinks } from "../connectors/factcheck";
import { applySeriesTransform, fetchEurostat, fetchIne, observationToEvidence, pickObservations } from "../connectors/statistics";
import type { FetchLike } from "../connectors/common";

export const PIPELINE_VERSION = "2.1.0";

export interface Deps {
  llm: Llm;
  fetchImpl: FetchLike;
  mode: "demo" | "live";
  factcheckKey?: string;
  maxClaims: number;
  /** Clave opcional de NCBI (sube el límite de PubMed de 3 a 10 peticiones/s). */
  ncbiKey?: string;
  contactEmail?: string;
}


export interface ExtractResult {
  claims: Claim[];
  dropped_claims: number;
  injection_suspected: boolean;
  hidden_content_removed: boolean;
  limitations: string[];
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
  for (const c of result.claims) {
    const span = locateSpan(c.claim_text, text);
    // El modelo no puede inventar afirmaciones: deben estar en el texto.
    if (!span) {
      dropped++;
      continue;
    }
    claims.push({
      id: `c${claims.length + 1}`,
      claim_text: c.claim_text,
      normalized_claim: c.normalized_claim,
      claim_type: c.claim_type,
      temporal_scope: c.temporal_scope ?? null,
      geographic_scope: c.geographic_scope ?? null,
      checkworthy: c.checkworthy,
      span,
    });
    if (claims.length >= deps.maxClaims) break;
  }
  if (dropped > 0) limitations.push(`Se descartaron ${dropped} afirmaciones propuestas por la IA que no aparecían literalmente en el texto.`);
  if (injection) limitations.push("El texto contiene frases que parecen instrucciones dirigidas a sistemas de IA; se han tratado como datos y la confianza es menor.");
  if (hidden) limitations.push("Se eliminaron caracteres invisibles u ocultos del texto antes de analizarlo.");
  if (claims.length === 0) limitations.push("No se encontraron afirmaciones comprobables en el texto.");
  return { claims, dropped_claims: dropped, injection_suspected: injection, hidden_content_removed: hidden, limitations, versions: versions(deps) };
}

export interface EvidenceView extends Evidence {
  stance: ReadEvidence["stance"];
  quote: string | null;
  quote_valid: boolean;
  same_claim: ReadEvidence["same_claim"];
  stat: StatComparison | null;
  reliability: Reliability;
}

export interface AssessResult {
  claim_id: string;
  final: FinalAssessment & { technical: string; plain: string; agreement_text: string; doubtful: boolean; doubtful_sources: string[] };
  rules: RulesResult & { policy_version: string };
  llm: LlmJudgeOutcome & { model: string };
  evidence: EvidenceView[];
  verifier_links: { name: string; url: string }[];
  limitations: string[];
  what_would_change: string;
  sensitive_domain: "salud" | "elecciones" | "derecho" | null;
  versions: Versions;
}

const NON_FACTUAL_TYPES = new Set(["opinion", "prediction", "satire", "unverifiable"]);

export async function assess(req: AssessRequest, deps: Deps): Promise<AssessResult> {
  const claim = req.claim;
  const limitations: string[] = [];
  const evidence: Evidence[] = [];
  const coverage: Coverage = { factcheck_ok: false, statistics_applicable: false, statistics_ok: false };
  const statByEvidence = new Map<string, { stat: StatComparison; role: "claimed_period" | "latest" }>();
  const searchText = `${claim.normalized_claim} ${claim.claim_text}`;
  const domain = sensitiveDomain(searchText);

  if (!NON_FACTUAL_TYPES.has(claim.claim_type)) {
    // 1. ¿Ya fue verificada? (verificaciones previas)
    try {
      if (deps.mode === "demo") {
        evidence.push(...(await demoFactChecks(searchText)));
        coverage.factcheck_ok = true;
      } else if (deps.factcheckKey) {
        evidence.push(...(await searchFactChecks(claim.normalized_claim, deps.factcheckKey, deps.fetchImpl)));
        coverage.factcheck_ok = true;
      } else {
        limitations.push("La búsqueda automática de verificaciones previas no está configurada; usa los enlaces a los verificadores.");
      }
    } catch {
      limitations.push("No se pudo consultar la base de verificaciones previas.");
    }

    // 1b. Literatura científica (solo temas de salud y con un modelo real,
    //     que traduce la afirmación a una consulta en inglés para PubMed).
    if (domain === "salud") {
      coverage.science_applicable = true;
      try {
        const q = await deps.llm.toEnglishQuery(claim);
        if (q) {
          const papers = await searchPubMed(q, deps.fetchImpl, { apiKey: deps.ncbiKey, email: deps.contactEmail, max: 3 });
          evidence.push(...papers);
          coverage.science_ok = true;
          if (papers.some((p) => p.rating === "Publicación retractada")) {
            limitations.push("Uno de los artículos encontrados está retractado: se muestra, pero no cuenta como evidencia.");
          }
        } else {
          coverage.science_applicable = false;
          limitations.push("La búsqueda en literatura científica requiere el modo con IA real; no se ha consultado PubMed.");
        }
      } catch {
        limitations.push("No se pudo consultar PubMed.");
      }
    }

    // 2. Estadísticas oficiales: se interpreta qué afirma la cifra (nivel,
    //    variación, tendencia o proporción) y solo se usan series compatibles.
    const periods = extractPeriods(claim.claim_text);
    const geo = detectGeo(searchText, req.country);
    const measure = interpretClaim(claim.claim_text);
    const series = matchSeries(searchText, geo, periods.target)
      .filter((s) => seriesFits(s, measure))
      .slice(0, 2);
    coverage.statistics_applicable = series.length > 0;
    if (measure.kind === "none" && matchSeries(searchText, geo, periods.target).length > 0) {
      limitations.push(measure.reason);
    }
    for (const s of series) {
      try {
        const raw = s.provider === "INE" ? await fetchIne(s, deps.fetchImpl) : await fetchEurostat(s, geo, deps.fetchImpl);
        const obs = applySeriesTransform(raw, s);
        coverage.statistics_ok = true;
        const picked = pickObservations(obs, s, periods.sinceOnly ? null : periods.target, periods.base);
        if (!picked) {
          limitations.push(`${s.provider} todavía no tiene dato de «${s.indicator}» para el periodo indicado.`);
          continue;
        }
        const ev = await observationToEvidence(s, geo, picked, obs);
        evidence.push(ev);
        const stat = evaluateStatClaim(
          measure,
          s,
          { value: picked.target.value, label: picked.target.periodLabel },
          picked.base ? { value: picked.base.value, label: picked.base.periodLabel } : null,
        );
        statByEvidence.set(ev.id, { stat, role: picked.role });
        if (picked.role === "latest") {
          limitations.push(`La afirmación no indica fecha; se ha comparado con el último dato disponible (${picked.target.periodLabel}).`);
        }
        if (s.note) limitations.push(s.note);
      } catch {
        limitations.push(`No se pudo consultar ${s.provider} (${s.indicator}).`);
      }
    }
  }

  // 3. Lectura de evidencias: las estadísticas las decide el código;
  //    las verificaciones previas las lee el LLM y se valida la cita.
  const readings: ReadEvidence[] = [];
  for (const e of evidence) {
    const st = statByEvidence.get(e.id);
    if (e.kind === "statistic" && st) {
      readings.push({
        evidence: e,
        stance: st.stat.verdict === "matches" ? "supports" : st.stat.verdict === "does_not_match" ? "contradicts" : "neutral",
        quote: e.fragment,
        quote_valid: true,
        same_claim: "not_applicable",
        confidence: 1,
        stat: st.stat,
        stat_role: st.role,
      });
    }
  }
  // Verificaciones previas y artículos científicos los lee el LLM, con cita literal obligatoria.
  const factchecks = evidence.filter((e) => e.kind === "factcheck" || e.kind === "scientific");
  if (factchecks.length > 0) {
    try {
      const read = await deps.llm.readEvidence(claim, factchecks);
      for (const e of factchecks) {
        const r = read.readings.find((x) => x.evidence_id === e.id);
        const quoteValid = !!r?.quote && quoteIsLiteral(r.quote, e.fragment);
        readings.push({
          evidence: e,
          stance: r ? (r.same_claim === "different" ? "neutral" : r.stance) : "insufficient",
          quote: quoteValid ? r!.quote : null,
          quote_valid: quoteValid,
          same_claim: r?.same_claim ?? "different",
          confidence: r?.confidence ?? 0,
          stat: null,
        });
      }
    } catch (e) {
      if (e instanceof LlmError) console.log(JSON.stringify({ evt: "llm_fallback", stage: "read", code: e.kind, detail: e.detail ?? null }));
      limitations.push("La IA no pudo leer las verificaciones previas; se muestran sin interpretar.");
      for (const e of factchecks) {
        readings.push({ evidence: e, stance: "insufficient", quote: null, quote_valid: false, same_claim: "different", confidence: 0, stat: null });
      }
    }
  }

  // 4. Juez A (reglas) y juez B (LLM), por separado.
  const rules = judgeByRules(claim, readings, coverage);
  let verdict = null;
  if (!NON_FACTUAL_TYPES.has(claim.claim_type)) {
    try {
      verdict = await deps.llm.judge(
        claim,
        evidence.map((e) => ({ evidence: e, stat: statByEvidence.get(e.id)?.stat ?? null })),
      );
    } catch (e) {
      if (e instanceof LlmError) console.log(JSON.stringify({ evt: "llm_fallback", stage: "judge", code: e.kind, detail: e.detail ?? null }));
      limitations.push("La segunda verificación (IA) no estuvo disponible; el resultado se basa solo en reglas.");
    }
  }
  const llm = sanitizeLlmVerdict(verdict, evidence, readings, rules);
  if (llm.dropped_citations.length > 0) limitations.push("Se descartaron citas de la IA que no correspondían a evidencias recuperadas.");
  const combined = combine(rules, llm, readings);
  // Temas sensibles: nunca un resultado firme automático; siempre con aviso.
  const final = domain && !NON_FACTUAL_TYPES.has(claim.claim_type)
    ? { ...combined, provisional: true, confidence_note: `${combined.confidence_note} Tema sensible (${domain}): el resultado es siempre provisional y debe revisarlo una persona experta.` }
    : combined;
  // Fuentes dudosas que se pronuncian: si el resultado no es firme, se
  // etiqueta como «fuente dudosa» en lugar de «provisional».
  const doubtfulSources = [...new Set(
    readings
      .filter((r) => (r.stance === "supports" || r.stance === "contradicts") && isDoubtful(r.evidence))
      .map((r) => r.evidence.source_name),
  )];
  const notFirm = final.provisional || final.label === "insufficient" || final.label === "unproven";
  const doubtful = doubtfulSources.length > 0 && notFirm && !NON_FACTUAL_TYPES.has(claim.claim_type);
  if (doubtful) {
    limitations.push(`Fuente dudosa: ${doubtfulSources.join(", ")}. No se ha usado como prueba; contrasta con verificadores reconocidos o fuentes oficiales.`);
  }
  if (domain && !NON_FACTUAL_TYPES.has(claim.claim_type)) {
    limitations.push(
      domain === "salud"
        ? "Tema de salud: VerificaIA no da consejo médico. Consulta a profesionales sanitarios y fuentes oficiales (Ministerio de Sanidad, OMS)."
        : domain === "elecciones"
          ? "Tema electoral: consulta la información oficial de la Junta Electoral Central y del Ministerio del Interior."
          : "Tema jurídico: consulta el texto oficial de la norma (BOE) o a un profesional del derecho.",
    );
  }

  return {
    claim_id: claim.id,
    final: {
      ...final,
      provisional: doubtful ? false : final.provisional,
      doubtful,
      doubtful_sources: doubtful ? doubtfulSources : [],
      technical: TECHNICAL_NAME[final.label],
      plain: PLAIN_TEXT[final.label],
      agreement_text: AGREEMENT_TEXT[final.agreement],
    },
    rules: { ...rules, policy_version: POLICY_VERSION },
    llm: { ...llm, model: deps.llm.name },
    evidence: readings.map((r) => ({
      ...r.evidence,
      stance: r.stance,
      quote: r.quote,
      quote_valid: r.quote_valid,
      same_claim: r.same_claim,
      stat: r.stat,
      reliability: assessSource(r.evidence),
    })),
    verifier_links: NON_FACTUAL_TYPES.has(claim.claim_type) ? [] : verifierSearchLinks(claim.normalized_claim),
    limitations,
    what_would_change: llm.what_would_change || defaultWhatWouldChange(final.label, coverage),
    sensitive_domain: domain,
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
