/**
 * Informe de verificación: convierte un análisis guardado en un modelo
 * comprensible (resultado, nivel de certeza justificado, evidencias con
 * enlaces, contradicciones y limitaciones) y lo presenta como HTML.
 *
 * Funciones puras, sin acceso a red ni al DOM: se usan en /informe y para
 * descargar el informe como archivo HTML independiente. Todo el texto se
 * escapa; los enlaces solo pueden ser http(s).
 */
import { globalAssessment } from "./global-verdict.js";
import { temporalMismatch } from "./temporal.js";


export const PLAIN = {
  supported: "Las fuentes lo confirman", refuted: "Las fuentes lo contradicen", misleading: "Tiene parte de verdad, pero engaña",
  unproven: "No hemos encontrado pruebas", disputed: "Las fuentes fiables no se ponen de acuerdo", outdated: "Fue cierto, pero ya no",
  satire: "Es humor, no una noticia", opinion: "Es una opinión, no un dato", prediction: "Habla del futuro; no se puede comprobar aún",
  unverifiable: "No se puede comprobar con datos", insufficient: "No tenemos datos suficientes para decir nada",
};
export const TONE = {
  supported: "ok", refuted: "bad", misleading: "warn", outdated: "warn", disputed: "warn",
  unproven: "neutral", insufficient: "neutral", opinion: "neutral", prediction: "neutral", satire: "neutral", unverifiable: "neutral",
};
const NON_FACTUAL = new Set(["opinion", "prediction", "satire", "unverifiable"]);
const KIND = { factcheck: "Verificación publicada", statistic: "Estadística oficial", scientific: "Artículo científico" };
const STANCE = { supports: "La apoya", contradicts: "La contradice", neutral: "No se pronuncia", insufficient: "No permite saberlo" };
const CERTAINTY = { alta: "Alta", media: "Media", baja: "Baja" };
const EV_TYPE = { directa: "Directa", indirecta: "Indirecta", contexto: "Contexto complementario", no_comprobada: "No comprobada" };
const CHECK = { con_resultados: "con resultados", sin_resultados: "sin resultados", no_ejecutada: "no ejecutada", error: "no se pudo consultar", limite: "límite del servicio gratuito", no_aplica: "no aplicable" };

/** Qué hacer con cada resultado, en lenguaje claro. */
export const ADVICE = {
  supported: "Puedes darlo por cierto según las fuentes citadas. Si lo compartes, enlaza la fuente original.",
  refuted: "No lo compartas. Si ya lo has hecho, comparte también la verificación o la fuente que lo desmiente.",
  misleading: "No lo compartas tal cual: añade el contexto o el dato que falta.",
  outdated: "Comprueba la fecha: el dato era cierto antes, pero ha cambiado.",
  disputed: "Hay fuentes fiables que no coinciden. Lee las dos posturas antes de sacar conclusiones.",
  unproven: "No hay pruebas a favor. Busca la fuente original antes de creerlo o compartirlo.",
  insufficient: "Con lo encontrado no se puede decir si es cierto. Espera a que haya fuentes fiables.",
  opinion: "Es una opinión: puedes estar de acuerdo o no, pero no es un dato comprobable.",
  prediction: "Habla del futuro: todavía no se puede comprobar.",
  satire: "Parece humor: comprueba que quien lo comparte sabe que no es una noticia real.",
  unverifiable: "Es demasiado general para comprobarlo con datos.",
};

const AGREEMENT = {
  coinciden: "Las dos comprobaciones independientes (reglas fijas e IA) llegan a la misma conclusión.",
  discrepan_grado: "Las dos comprobaciones no coinciden del todo; se muestra la conclusión más prudente.",
  discrepan_sentido: "Las dos comprobaciones llegan a conclusiones opuestas; por eso el resultado es «en disputa».",
  solo_reglas: "Solo se pudo hacer la comprobación por reglas (la IA no dio un resultado respaldado por fuentes).",
  tipo_no_factual: "No es una afirmación de hecho, así que no se evalúa como verdadera o falsa.",
};

export function safeUrl(u) {
  try {
    const url = new URL(String(u));
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const fmtDate = (s) => {
  if (!s) return "";
  if (/^\d{4}$/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
};

/** Justificación del nivel de certeza a partir de lo que realmente se encontró. */
export function certaintyFor(c, as) {
  const f = as.final;
  if (NON_FACTUAL.has(f.label) || NON_FACTUAL.has(c.claim_type)) {
    return { level: "No aplica", reasons: [AGREEMENT.tipo_no_factual] };
  }
  const reasons = [];
  const ev = as.evidence ?? [];
  const reliable = ev.filter((e) => e.reliability?.level !== "dudosa" && e.reliability?.level !== "no_evaluada");
  const sup = reliable.filter((e) => (e.pertinence ? e.pertinence === "demuestra" : e.stance === "supports"));
  const con = reliable.filter((e) => (e.pertinence ? e.pertinence === "contradice" : e.stance === "contradicts"));
  const quoted = reliable.filter((e) => (e.stance === "supports" || e.stance === "contradicts") && e.quote_valid && e.kind !== "statistic");
  const stats = ev.filter((e) => e.kind === "statistic" && e.stat && e.stat.verdict !== "not_comparable");
  const prior = ev.filter((e) => e.kind === "factcheck" && (e.same_claim === "same" || e.same_claim === "variant"));
  const doubtful = ev.filter((e) => (e.reliability?.level === "dudosa" || e.reliability?.level === "no_evaluada") && (e.stance === "supports" || e.stance === "contradicts"));
  const backing = as.plausibility?.backing ?? [];

  reasons.push(AGREEMENT[f.judges_agreement ?? f.agreement] ?? f.agreement_text ?? "");
  if (as.engines?.joint?.relation?.text) reasons.push(as.engines.joint.relation.text);
  for (const b of as.engines?.joint?.confidence_basis ?? []) reasons.push(b);
  if (sup.length || con.length) {
    reasons.push(`Fuentes fiables que se pronuncian: ${plural(sup.length, "la apoya", "la apoyan")} y ${plural(con.length, "la contradice", "la contradicen")}.`);
  } else {
    reasons.push("Ninguna fuente fiable se pronuncia claramente sobre esta afirmación.");
  }
  if (quoted.length) reasons.push(`${plural(quoted.length, "fuente aporta", "fuentes aportan")} una cita literal comprobada automáticamente en el texto original.`);
  if (stats.length) reasons.push(`Se ha comparado con ${plural(stats.length, "estadística oficial", "estadísticas oficiales")} (${[...new Set(stats.map((e) => e.source_name))].join(", ")}).`);
  if (prior.length) reasons.push(`Ya ${prior.length === 1 ? "existe 1 verificación publicada" : `existen ${prior.length} verificaciones publicadas`} sobre esta afirmación o una parecida.`);
  if (backing.length) reasons.push(`Contradice un principio científico establecido, respaldado por ${plural(backing.length, "artículo académico", "artículos académicos")} con cita literal.`);
  if (doubtful.length) reasons.push(`${plural(doubtful.length, "fuente dudosa o no evaluada se ha", "fuentes dudosas o no evaluadas se han")} mostrado, pero no se ha usado como prueba.`);
  if (as.sensitive_domain) reasons.push(`Tema sensible (${as.sensitive_domain}): el resultado se marca como provisional.`);
  if (f.provisional) reasons.push("El resultado es provisional: no hay pruebas suficientes para un resultado firme.");
  reasons.push("La certeza es orientativa: todavía no se ha calibrado con casos etiquetados por verificadores profesionales.");
  const level = `${CERTAINTY[f.confidence] ?? f.confidence}${f.provisional ? " (provisional)" : ""}`;
  return { level, reasons: reasons.filter(Boolean) };
}

/** Contradicciones detectadas entre fuentes y entre las dos comprobaciones. */
export function contradictionsFor(as) {
  const out = [];
  const ev = as.evidence ?? [];
  const reliable = ev.filter((e) => e.reliability?.level !== "dudosa" && e.reliability?.level !== "no_evaluada");
  const sup = reliable.filter((e) => (e.pertinence ? e.pertinence === "demuestra" : e.stance === "supports"));
  const con = reliable.filter((e) => (e.pertinence ? e.pertinence === "contradice" : e.stance === "contradicts"));
  if (sup.length && con.length) {
    out.push(`Las fuentes fiables no coinciden: ${sup.map((e) => e.source_name).join(", ")} la ${sup.length === 1 ? "apoya" : "apoyan"}; ${con.map((e) => e.source_name).join(", ")} la ${con.length === 1 ? "contradice" : "contradicen"}.`);
  }
  if (as.llm && !as.llm.abstained && as.llm.label && as.rules?.label && as.llm.label !== as.rules.label) {
    out.push(`La comprobación por reglas concluye «${PLAIN[as.rules.label] ?? as.rules.label}» y la de IA «${PLAIN[as.llm.label] ?? as.llm.label}».`);
  }
  const doubtful = ev.filter((e) => e.reliability?.level === "dudosa" && (e.stance === "supports" || e.stance === "contradicts"));
  for (const d of doubtful) {
    const opposite = d.stance === "supports" ? con : sup;
    if (opposite.length) out.push(`${d.source_name} (fuente dudosa) ${d.stance === "supports" ? "la apoya" : "la contradice"}, en contra de lo que dicen las fuentes fiables.`);
  }
  const stats = ev.filter((e) => e.kind === "statistic" && e.stat?.verdict === "does_not_match");
  for (const s of stats) out.push(`El dato no coincide con la estadística oficial de ${s.source_name}${s.stat?.explanation ? `: ${s.stat.explanation}` : "."}`);
  return out;
}

function evidenceRow(e) {
  return {
    source: e.source_name,
    kind: KIND[e.kind] ?? e.kind,
    stance: STANCE[e.stance] ?? e.stance,
    quote: e.kind === "statistic" ? (e.stat?.explanation ?? null) : (e.quote_valid ? e.quote : null),
    rating: e.kind === "factcheck" ? e.rating : null,
    date: fmtDate(e.data?.period ?? e.published_at),
    url: safeUrl(e.url),
    title: e.title,
    doubtful: e.reliability?.level === "dudosa" || e.reliability?.level === "no_evaluada" ? `${e.reliability.level === "dudosa" ? "Fuente dudosa" : "Fuente no evaluada"}: ${(e.reliability.reasons ?? []).join(" ")}` : null,
  };
}

/** Modelo completo del informe a partir de un análisis guardado. */
export function buildReportModel(a) {
  const claims = a.extraction?.claims ?? [];
  const byId = new Map((a.assessments ?? []).map((x) => [x.claim_id, x]));
  const tally = { ok: 0, bad: 0, warn: 0, neutral: 0 };
  const sources = new Map();
  const items = claims.map((c, i) => {
    const as = byId.get(c.id);
    if (!as || as.error || !as.final) {
      tally.neutral++;
      return { n: i + 1, text: c.claim_text, error: as?.error ?? "No se pudo comprobar." };
    }
    tally[TONE[as.final.label] ?? "neutral"]++;
    const evidence = (as.evidence ?? []).map(evidenceRow);
    for (const e of evidence) if (e.url) sources.set(e.url, `${e.source} — ${e.title}`);
    for (const b of as.plausibility?.backing ?? []) { const u = safeUrl(b.url); if (u) sources.set(u, `${b.source_name} — ${b.title}`); }
    const certainty = certaintyFor(c, as);
    return {
      n: i + 1,
      text: c.claim_text,
      label: as.final.label,
      tone: TONE[as.final.label] ?? "neutral",
      result: as.final.verdict?.word ?? PLAIN[as.final.label] ?? as.final.plain,
      verdict: as.final.verdict ?? null,
      doubtful: !!as.final.doubtful,
      certainty,
      explanation: as.llm && !as.llm.abstained && as.llm.rationale ? as.llm.rationale : null,
      rule_reasons: as.rules?.reasons ?? [],
      evidence,
      science: as.plausibility && ["impossible", "very_unlikely"].includes(as.plausibility.category)
        ? { principle: as.plausibility.principle, backing: (as.plausibility.backing ?? []).map((b) => ({ ...b, url: safeUrl(b.url) })), databases: as.plausibility.databases ?? [] }
        : null,
      contradictions: contradictionsFor(as),
      limitations: [...(as.limitations ?? [])],
      what_would_change: as.what_would_change ?? "",
      advice: as.final.verdict?.advice ?? ADVICE[as.final.label] ?? "",
      links: (as.verifier_links ?? []).map((l) => ({ name: l.name, url: safeUrl(l.url) })).filter((l) => l.url),
      engines: as.engines ?? null,
      learn: as.learn ?? null,
      triangulation: as.triangulation ?? null,
      temporal_gap: temporalMismatch(as.final.verdict?.basis?.date, a.input?.reference_date ?? null),
      explain3: as.explain3 ?? null,
      trace: (as.evidence ?? []).map((e) => ({
        evidence: e.kind === "statistic" ? (e.stat?.explanation ?? e.title) : (e.quote_valid && e.quote ? e.quote : e.title),
        source: e.source_name, url: safeUrl(e.url), date: fmtDate(e.data?.period ?? e.published_at),
        type: EV_TYPE[e.evidence_type] ?? "—", role: e.role ?? STANCE[e.stance] ?? "", quality: e.quality ?? null,
      })),
    };
  });
  const art = a.input?.article;
  return {
    id: a.id,
    created_at: a.created_at,
    generated_at: new Date().toISOString(),
    origin: art ? { kind: art.site_name ? `Noticia (${art.site_name})` : "Noticia", title: art.title ?? "(sin título)", url: safeUrl(art.canonical_url ?? art.final_url ?? art.url) }
      : { kind: "Texto aportado por la persona usuaria", title: null, url: null },
    country: a.input?.country ?? "ES",
    reference_date: a.input?.reference_date ?? null,
    tally,
    total: claims.length,
    global: claims.length ? globalAssessment(claims.map((c) => { const as = byId.get(c.id); return as?.final && !as.error ? (as.final.verdict?.key ?? LABEL_KEY[as.final.label] ?? "no_verificado") : "no_verificado"; })) : null,
    items,
    global_limitations: [...(a.extraction?.limitations ?? [])],
    headline: a.extraction?.headline_check ?? null,
    transparency: transparencyOf(a),
    sources: [...sources.entries()].map(([url, name]) => ({ url, name })),
    versions: a.extraction?.versions ?? {},
  };
}

/** Qué se consultó, con qué resultado, si se usó IA, si hubo límites y abstenciones. */
export function transparencyOf(a) {
  const services = new Map();
  let limits = false;
  let abstentions = 0;
  for (const as of a.assessments ?? []) {
    for (const c of as.engines?.documentary?.checks ?? []) {
      const prev = services.get(c.service);
      // Se conserva el peor estado (un fallo pesa más que un éxito en otra afirmación).
      const rank = { error: 5, limite: 5, no_ejecutada: 4, sin_resultados: 3, con_resultados: 2, no_aplica: 1 };
      if (!prev || rank[c.status] > rank[prev]) services.set(c.service, c.status);
      if (c.status === "limite") limits = true;
    }
    if (as.engines?.joint?.abstained) abstentions++;
  }
  const v = a.extraction?.versions ?? {};
  const fallback = (a.extraction?.limitations ?? []).some((l) => /separador automático/.test(l));
  return {
    services: [...services.entries()].map(([service, status]) => ({ service, status: CHECK[status] ?? status })),
    ai: v.mode === "demo" ? "Modo demostración: sin IA real." : `Sí: ${v.llm ?? "modelo de lenguaje"}${fallback ? " (la separación de afirmaciones usó reglas porque la IA no estuvo disponible)" : ""}.`,
    limits: limits || fallback,
    abstentions,
  };
}

const LABEL_KEY = { refuted: "falso", misleading: "enganoso", outdated: "enganoso", supported: "verdadero", disputed: "en_disputa", opinion: "opinion", prediction: "prediccion", satire: "humor", unverifiable: "no_verificable" };

export function summaryLine(m) {
  if (!m.total) return "No se encontraron afirmaciones comprobables en el texto.";
  const parts = [];
  if (m.tally.bad) parts.push(plural(m.tally.bad, "contradicha por las fuentes", "contradichas por las fuentes"));
  if (m.tally.warn) parts.push(plural(m.tally.warn, "engañosa, desactualizada o en disputa", "engañosas, desactualizadas o en disputa"));
  if (m.tally.ok) parts.push(plural(m.tally.ok, "confirmada", "confirmadas"));
  if (m.tally.neutral) parts.push(plural(m.tally.neutral, "sin pruebas suficientes o no comprobable", "sin pruebas suficientes o no comprobables"));
  return `${plural(m.total, "afirmación analizada", "afirmaciones analizadas")}: ${parts.join("; ")}.`;
}

/* ---------- presentación HTML ---------- */

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}
const link = (url, text) => url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text);
const MARK = { ok: "✓", bad: "✗", warn: "!", neutral: "–" };

/** Cuerpo del informe (sin <html>), con encabezados a partir de h2. */
export function reportBody(m) {
  const date = fmtDate(m.created_at);
  const h = [];
  h.push(`<header class="report-head"><p class="report-kicker">Informe de verificación · VER-ÍA</p>`);
  h.push(`<h1>Informe de verificación</h1>`);
  h.push(`<dl class="report-meta"><dt>Fecha del análisis</dt><dd>${esc(date)}</dd>`);
  h.push(`<dt>Contenido analizado</dt><dd>${esc(m.origin.kind)}${m.origin.title ? `: ${link(m.origin.url, m.origin.title)}` : ""}</dd>`);
  h.push(`<dt>País de referencia</dt><dd>${esc(m.country)}</dd>`);
  if (m.reference_date) h.push(`<dt>Fecha del contenido</dt><dd>${esc(fmtDate(m.reference_date))}</dd>`);
  h.push(`</dl></header>`);

  h.push(`<section aria-labelledby="r-sum"><h2 id="r-sum">1. Resumen</h2>${m.global ? `<p class="report-global tone-${m.global.tone === "danger" ? "bad" : m.global.tone === "warning" ? "warn" : m.global.tone === "success" ? "ok" : "neutral"}"><strong>Valoración del texto: ${esc(m.global.word)}.</strong> ${esc(m.global.why)}</p>` : ""}<p class="report-summary">${esc(summaryLine(m))}</p>`);
  if (m.items.length) {
    h.push(`<table class="report-table"><caption>Resultado de cada afirmación</caption><thead><tr><th scope="col">N.º</th><th scope="col">Afirmación</th><th scope="col">Resultado</th><th scope="col">Certeza</th></tr></thead><tbody>`);
    for (const it of m.items) {
      h.push(`<tr><td>${it.n}</td><td>${esc(it.text)}</td><td>${it.error ? "No se pudo comprobar" : `<span class="tone-${it.tone}"><span aria-hidden="true">${MARK[it.tone]}</span> ${esc(it.result)}</span>${it.doubtful ? " (fuente dudosa)" : ""}`}</td><td>${it.error ? "—" : esc(it.certainty.level)}</td></tr>`);
    }
    h.push(`</tbody></table>`);
  }
  if (m.headline && m.headline.verdict !== "not_evaluable") {
    h.push(`<p><strong>Titular:</strong> «${esc(m.headline.headline)}». ${esc(m.headline.title)}.${m.headline.explanation ? ` ${esc(m.headline.explanation)}` : ""}</p>`);
  }
  h.push(`</section>`);

  h.push(`<section aria-labelledby="r-claims"><h2 id="r-claims">2. Análisis de cada afirmación</h2>`);
  for (const it of m.items) {
    h.push(`<article class="report-claim"><h3>Afirmación ${it.n}</h3><blockquote>${esc(it.text)}</blockquote>`);
    if (it.error) { h.push(`<p>No se pudo comprobar: ${esc(it.error)}</p></article>`); continue; }
    h.push(`<p class="report-result tone-${it.tone}"><strong><span aria-hidden="true">${MARK[it.tone]}</span> Resultado: ${esc(it.result)}</strong></p>`);
    if (it.verdict?.sentence) h.push(`<p class="report-verdict">${esc(it.verdict.sentence).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")}</p>`);
    if (it.verdict?.basis?.url && /^https?:\/\//.test(it.verdict.basis.url)) h.push(`<p class="report-basis"><strong>${esc(it.verdict.basis.text)}${it.verdict.basis.date ? ` (${esc(it.verdict.basis.date)})` : ""}:</strong> <a href="${esc(it.verdict.basis.url)}" rel="noopener noreferrer">${esc(it.verdict.basis.url)}</a></p>`);
    if (it.advice) h.push(`<p><strong>Qué hacer:</strong> ${esc(it.advice)}</p>`);
    if (it.temporal_gap) h.push(`<p class="report-temporal"><strong>Posible desajuste temporal:</strong> la fuente es ${it.temporal_gap >= 730 ? `unos ${Math.round(it.temporal_gap / 365)} años` : "más de un año"} anterior a la fecha del contenido. Comprueba que hable del mismo hecho.</p>`);
    if (it.explain3) {
      h.push(`<dl class="report-explain3"><dt>Qué se ha podido comprobar</dt><dd>${esc(it.explain3.checked)}</dd><dt>Qué lo sostiene</dt><dd>${esc(it.explain3.evidence)}</dd><dt>Qué sigue sin demostrarse</dt><dd>${esc(it.explain3.unproven)}</dd>${it.explain3.why ? `<dt>Por qué este resultado</dt><dd>${esc(it.explain3.why)}</dd>` : ""}</dl>`);
    }
    if (it.explanation) h.push(`<p><strong>Explicación:</strong> ${esc(it.explanation)}</p>`);
    if (it.triangulation?.families) {
      const said = (f) => f.supports && f.contradicts ? "unas apoyan y otras contradicen" : f.supports ? "apoya" : f.contradicts ? "contradice" : f.status === "con_resultados" ? "no se pronuncia" : "—";
      const st = { con_resultados: "consultada", sin_resultados: "sin resultados", error: "no respondió", no_consultada: "no aplica" };
      h.push(`<h4>Contraste entre fuentes (triangulación)</h4><p>${esc(it.triangulation.summary)}</p><table class="report-tri"><thead><tr><th scope="col">Tipo de fuente</th><th scope="col">Búsqueda</th><th scope="col">Qué dice</th><th scope="col">Fuentes</th></tr></thead><tbody>${it.triangulation.families.map((f) => `<tr><th scope="row">${esc(f.label)}</th><td>${esc(st[f.status] ?? f.status)}</td><td>${esc(said(f))}</td><td>${esc(f.sources.join(", ") || "—")}</td></tr>`).join("")}</tbody></table>`);
    }

    if (it.engines) {
      const m1 = it.engines.common_sense, d = it.engines.documentary, j = it.engines.joint;
      h.push(`<div class="report-engines">`);
      h.push(`<section class="report-engine"><h4>Motor 1 · Sentido común: ${esc(m1.title)}</h4>${m1.explanation ? `<p>${esc(m1.explanation)}</p>` : ""}`);
      if (m1.principle) h.push(`<p><strong>Conocimiento en juego:</strong> ${esc(m1.principle)}</p>`);
      for (const [t, xs] of [["Contradicciones", m1.contradictions], ["Excepciones posibles", m1.exceptions], ["Explicaciones alternativas", m1.alternative_explanations], ["Limitaciones", m1.limitations]]) {
        if (xs?.length) h.push(`<p><strong>${t}:</strong></p><ul>${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
      }
      h.push(`</section>`);
      h.push(`<section class="report-engine"><h4>Motor 2 · Verificación documental: ${esc(d.title)}${d.provisional ? " (provisional)" : ""}</h4><p>${esc(d.summary)}</p>`);
      if (d.temporal && (d.temporal.at_publication || d.temporal.current || d.temporal.published_at)) {
        const t = d.temporal;
        h.push(`<p><strong>Contexto temporal:</strong> ${[t.event_period && `acontecimiento: ${t.event_period}`, t.published_at && `publicación: ${fmtDate(t.published_at)}`, t.modified_at && `actualización: ${fmtDate(t.modified_at)}`, t.at_publication && `al publicarse: ${t.at_publication}`, t.current && `vigencia actual: ${t.current}`].filter(Boolean).map(esc).join(" · ")}</p>`);
      }
      h.push(`<p><strong>Servicios consultados:</strong> ${d.checks.map((c) => `${esc(c.service)} (${esc(CHECK[c.status] ?? c.status)})`).join("; ")}.</p></section>`);
      h.push(`<section class="report-engine report-joint"><h4>Motor 3 · Conclusión conjunta: ${esc(j.title)}</h4><p><strong>${esc(j.case_text)}.</strong> ${esc(j.engines_text)}</p>`);
      for (const [t, xs] of [["Argumentación", j.argument], ["Evidencias determinantes", j.determinant], ["Aspectos todavía desconocidos", j.unknowns], ["Recomendaciones", j.recommendations]]) {
        if (xs?.length) h.push(`<p><strong>${t}:</strong></p><ul>${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
      }
      h.push(`</section></div>`);
    }

    h.push(`<h4>Nivel de certeza: ${esc(it.certainty.level)}</h4><ul>${it.certainty.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`);

    h.push(`<h4>Evidencias</h4>`);
    if (it.evidence.length) {
      h.push(`<ul class="report-evidence">`);
      for (const e of it.evidence) {
        h.push(`<li><strong>${esc(e.source)}</strong> (${esc(e.kind)}${e.date ? `, ${esc(e.date)}` : ""}) — ${esc(e.stance)}.`);
        if (e.rating) h.push(` Conclusión del verificador: «${esc(e.rating)}».`);
        if (e.quote) h.push(` <q>${esc(e.quote)}</q>`);
        if (e.doubtful) h.push(` <em>No usada como prueba. ${esc(e.doubtful)}</em>`);
        h.push(` ${link(e.url, "Ver la fuente")}</li>`);
      }
      h.push(`</ul>`);
    } else {
      h.push(`<p>No se encontraron evidencias en las fuentes consultadas.</p>`);
    }
    if (it.science) {
      h.push(`<h4>Sentido común y ciencia</h4><p>${esc(it.science.principle)}</p>`);
      if (it.science.backing.length) {
        h.push(`<ul>${it.science.backing.map((b) => `<li><q>${esc(b.quote)}</q> — ${link(b.url, b.title)} (${esc(b.source_name)})</li>`).join("")}</ul>`);
      } else {
        h.push(`<p>No se encontró respaldo académico con cita literal; este aviso no se ha usado para el resultado.</p>`);
      }
      if (it.science.databases.length) h.push(`<p class="report-note">Bases académicas consultadas: ${esc(it.science.databases.join(", "))}.</p>`);
    }

    if (it.trace && !it.trace.length) h.push(`<h4>Tabla de trazabilidad</h4><p>No hay evidencias asociadas a esta afirmación: ninguna fuente consultada se pronunció.</p>`);
    if (it.trace?.length) {
      h.push(`<h4>Tabla de trazabilidad</h4><div class="table-wrap"><table class="report-table"><thead><tr><th scope="col">Evidencia</th><th scope="col">Fuente</th><th scope="col">Fecha</th><th scope="col">Valoración</th></tr></thead><tbody>`);
      for (const t of it.trace) h.push(`<tr><td>${esc(t.evidence)}</td><td>${link(t.url, t.source)}</td><td>${esc(t.date || "—")}</td><td>${esc(t.type)}: ${esc(t.role)}${t.quality ? ` (calidad ${esc(t.quality)})` : ""}</td></tr>`);
      h.push(`</tbody></table></div>`);
    }
    h.push(`<h4>Contradicciones</h4>`);
    h.push(it.contradictions.length ? `<ul>${it.contradictions.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p>No se han detectado contradicciones entre las fuentes consultadas ni entre las dos comprobaciones.</p>`);

    h.push(`<h4>Limitaciones</h4>`);
    const lim = [...it.limitations];
    if (it.what_would_change) lim.push(`Qué podría cambiar esta evaluación: ${it.what_would_change}`);
    h.push(lim.length ? `<ul>${lim.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p>No se han registrado limitaciones específicas.</p>`);

    if (it.learn) {
      const l = it.learn;
      h.push(`<h4>Aprende a detectar este bulo</h4>`);
      if (l.elements?.length) h.push(`<p><strong>Qué puede inducir a error:</strong></p><ul>${l.elements.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
      if (l.techniques?.length) h.push(`<p><strong>Técnicas que aparecen:</strong></p><ul>${l.techniques.map((t) => `<li>${esc(t.name)}: ${esc(t.why)}</li>`).join("")}</ul>`);
      if (l.knowledge?.length) h.push(`<p><strong>Qué conocimientos permiten cuestionarla:</strong></p><ul>${l.knowledge.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
      h.push(`<p><strong>Cómo comprobarla por tu cuenta:</strong></p><ol>${l.steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol><p>${esc(l.note)}</p>`);
    }
    if (it.links.length) h.push(`<h4>Para seguir verificando</h4><ul>${it.links.map((l) => `<li>${link(l.url, `Buscar en ${l.name}`)}</li>`).join("")}</ul>`);
    h.push(`</article>`);
  }
  h.push(`</section>`);

  const tr = m.transparency;
  h.push(`<section aria-labelledby="r-lim"><h2 id="r-lim">3. Transparencia y limitaciones generales</h2>`);
  if (tr) {
    h.push(`<p><strong>Uso de IA:</strong> ${esc(tr.ai)}</p>`);
    h.push(`<p><strong>Límites del servicio gratuito:</strong> ${tr.limits ? "se alcanzaron en algún paso; algunas comprobaciones no se hicieron" : "no se alcanzaron"}.</p>`);
    h.push(`<p><strong>Abstenciones:</strong> ${tr.abstentions ? `${tr.abstentions} ${tr.abstentions === 1 ? "afirmación sin conclusión" : "afirmaciones sin conclusión"} por falta de información` : "ninguna"}.</p>`);
    if (tr.services.length) h.push(`<p><strong>Servicios y comprobaciones:</strong></p><ul>${tr.services.map((x) => `<li>${esc(x.service)}: ${esc(x.status)}</li>`).join("")}</ul>`);
    h.push(`<p class="report-note">«Sin resultados» significa que la búsqueda se hizo y no encontró nada; «no se pudo consultar» significa que la búsqueda no llegó a hacerse.</p>`);
  }
  h.push(`<ul>`);
  for (const l of m.global_limitations) h.push(`<li>${esc(l)}</li>`);
  h.push(`<li>VER-ÍA es una ayuda automática, no un juez: combina un análisis de sentido común y una verificación documental, y puede equivocarse.</li>`);
  h.push(`<li>Solo se consultan fuentes públicas (verificaciones publicadas, estadísticas oficiales y bases académicas); que no aparezca una fuente no significa que no exista.</li>`);
  h.push(`<li>La certeza es orientativa: aún no está calibrada con casos revisados por verificadores profesionales.</li></ul></section>`);

  h.push(`<section aria-labelledby="r-src"><h2 id="r-src">4. Fuentes consultadas</h2>`);
  h.push(m.sources.length ? `<ol class="report-sources">${m.sources.map((s) => `<li>${link(s.url, s.name)}<br><span class="report-url">${esc(s.url)}</span></li>`).join("")}</ol>` : `<p>Ninguna fuente se pronunció sobre las afirmaciones.</p>`);
  h.push(`</section>`);

  h.push(`<section aria-labelledby="r-met"><h2 id="r-met">5. Método</h2><p>Cada afirmación pasa por dos motores independientes: el sentido común (conocimiento científico y lógica) y la verificación documental (verificaciones previas, estadísticas oficiales, literatura científica y prensa; con reglas fijas y un modelo de IA que solo puede citar fuentes recuperadas). Una síntesis compara ambos sin hacer una media y puede abstenerse. Las citas se comprueban automáticamente en el texto original. Más información: <a href="https://verificaia.nicera.workers.dev/metodo" target="_blank" rel="noopener noreferrer">Método, fuentes y límites</a>.</p>`);
  const v = m.versions;
  h.push(`<p class="report-note">Versiones: pipeline ${esc(v.pipeline ?? "?")}, reglas ${esc(v.policy ?? "?")}, IA ${esc(v.llm ?? "?")}, modo ${esc(v.mode ?? "?")}. Informe generado el ${esc(fmtDate(m.generated_at))}.</p></section>`);
  return h.join("");
}

const STANDALONE_CSS = `body{font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1b1f24;max-width:52rem;margin:2rem auto;padding:0 1rem}
h1{font-size:1.8rem;margin:.2rem 0 1rem}h2{font-size:1.3rem;margin-top:2rem;border-bottom:2px solid #007565;padding-bottom:.2rem}h3{font-size:1.15rem}h4{font-size:1rem;margin:1rem 0 .3rem}
blockquote{margin:.5rem 0;padding:.4rem .8rem;border-left:4px solid #007565;background:#f3f6f8}
.report-kicker{color:#007565;font-weight:600;margin:0}.report-meta{display:grid;grid-template-columns:max-content 1fr;gap:.2rem 1rem}.report-meta dt{font-weight:600}.report-meta dd{margin:0}
.report-table{border-collapse:collapse;width:100%}.report-table th,.report-table td{border:1px solid #c9d1d9;padding:.4rem;text-align:left;vertical-align:top}.report-table caption{text-align:left;font-weight:600;margin-bottom:.3rem}
.report-engine{border-left:4px solid #6b4fa3;padding:.2rem .8rem;margin:.6rem 0}.report-joint{border-left-color:#007565;background:#eef6f8}.table-wrap{overflow-x:auto}
.report-claim{border:1px solid #c9d1d9;border-radius:8px;padding:.6rem 1rem;margin:1rem 0;break-inside:avoid-page}
.tone-ok{color:#1a6b34}.tone-bad{color:#b42318}.tone-warn{color:#8a4b00}.tone-neutral{color:#3d4752}
.report-note,.report-url{color:#4b5563;font-size:.9rem;word-break:break-all}a{color:#0b4f61}`;

/** Documento HTML independiente para descargar (sin scripts). */
export function reportDocument(m) {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="generator" content="VER-ÍA (contenido generado con IA y comprobado con reglas fijas)"><meta name="ai-generated" content="true"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Informe de verificación · VER-ÍA · ${esc(fmtDate(m.created_at))}</title><style>${STANDALONE_CSS}</style></head><body><main>${reportBody(m)}</main></body></html>`;
}
