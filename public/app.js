// VER-ÍA – interfaz. Sin dependencias; todo el texto se inserta con textContent.
import { encodeSummary, summarize } from "./share-codec.js";
import { analyzeImageBytes } from "./image-forensics.js";
import { newsHintsFor } from "./news-client.js";
import { globalAssessment, keyOfWord } from "./global-verdict.js";
import { temporalMismatch } from "./temporal.js";
const API = "/api/v1";
const MAX_CHARS = 20000;
const $ = (id) => document.getElementById(id);

/* ---------- utilidades DOM seguras ---------- */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}
function safeUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}
function extLink(href, text) {
  const ok = safeUrl(href);
  return ok ? el("a", { href: ok, target: "_blank", rel: "noopener noreferrer" }, text, el("span", { class: "visually-hidden", text: " (se abre en otra pestaña)" })) : el("span", { text });
}
const SVG_NS = "http://www.w3.org/2000/svg";
function icon(kind) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const shapes = {
    ok: ["circle:12,12,10", "path:M7 12.5l3.2 3.2L17 9"],
    bad: ["circle:12,12,10", "path:M8 8l8 8M16 8l-8 8"],
    warn: ["path:M12 2.5L21.5 12 12 21.5 2.5 12z", "path:M12 7.5v5.5M12 16.2v.3"],
    neutral: ["rect:3,3,18,18", "path:M8 12h8"],
    question: ["circle:12,12,10", "path:M9.3 9.2a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2.9-1.2 1.7v.6M12 17.2v.3"],
    info: ["circle:12,12,10", "path:M12 11v6M12 7.5v.3"],
  }[kind] ?? [];
  for (const s of shapes) {
    const [type, data] = s.split(":");
    const n = document.createElementNS(SVG_NS, type);
    if (type === "circle") { const [cx, cy, r] = data.split(","); n.setAttribute("cx", cx); n.setAttribute("cy", cy); n.setAttribute("r", r); }
    else if (type === "rect") { const [x, y, w, h] = data.split(","); n.setAttribute("x", x); n.setAttribute("y", y); n.setAttribute("width", w); n.setAttribute("height", h); n.setAttribute("rx", "3"); }
    else n.setAttribute("d", data);
    n.setAttribute("fill", "none");
    n.setAttribute("stroke", "currentColor");
    n.setAttribute("stroke-width", "2");
    n.setAttribute("stroke-linecap", "round");
    n.setAttribute("stroke-linejoin", "round");
    svg.append(n);
  }
  return svg;
}
const TONE = {
  supported: "ok", refuted: "bad", misleading: "warn", disputed: "warn", outdated: "warn",
  unproven: "neutral", insufficient: "neutral", opinion: "neutral", satire: "neutral", prediction: "neutral", unverifiable: "neutral",
};
const TYPE_TEXT = {
  factual: "Hecho", statistical: "Dato estadístico", causal: "Relación causa-efecto", attributed_quote: "Cita atribuida",
  opinion: "Opinión", prediction: "Predicción", satire: "Sátira", unverifiable: "No verificable",
};
/** Explicación en lenguaje claro de cómo se llegó al resultado. */
const AGREEMENT_PLAIN = {
  coinciden: "Dos comprobaciones independientes llegan a la misma conclusión",
  discrepan_grado: "Las dos comprobaciones no coinciden del todo",
  discrepan_sentido: "Las dos comprobaciones se contradicen",
  solo_reglas: "Solo se pudo hacer una de las dos comprobaciones",
  tipo_no_factual: "No es un dato que se pueda comprobar",
};
const CONFIDENCE_PLAIN = { alta: "seguridad alta", media: "seguridad media", baja: "seguridad baja" };
const TONE_LABEL = {
  ok: ["confirmada", "confirmadas"], bad: ["desmentida", "desmentidas"], warn: ["con matices o en disputa", "con matices o en disputa"],
  neutral: ["sin conclusión", "sin conclusión"], doubt: ["con fuente dudosa", "con fuente dudosa"],
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const STANCE_TEXT = { supports: "La apoya", contradicts: "La contradice", neutral: "No se pronuncia", insufficient: "No permite saberlo" };

/* ---------- API ---------- */
/** Permite cancelar el análisis en curso. */
let analysisAbort = null;

async function api(path, body) {
  const headers = { "content-type": "application/json" };
  const res = await fetch(`${API}${path}`, { method: "POST", headers, body: JSON.stringify(body), signal: analysisAbort?.signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.detail ? `${data.title}. ${data.detail}` : data.title || `Error ${res.status}`;
    const fields = Array.isArray(data.errors) ? data.errors.map((e) => e.message).join(" ") : "";
    throw new Error([msg, fields].filter(Boolean).join(" "));
  }
  return data;
}

/* ---------- historial (IndexedDB) ---------- */
const DB_NAME = "verificaia";
function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("analyses", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function store(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction("analyses", mode);
    const r = fn(tx.objectStore("analyses"));
    tx.oncomplete = () => resolve(r?.result);
    tx.onerror = () => reject(tx.error);
  });
}
/** Máximo de análisis guardados en este navegador; se borran los más antiguos. */
const HISTORY_MAX = 100;
const saveAnalysis = async (a) => {
  await store("readwrite", (s) => s.put(a));
  const all = await listAnalyses();
  for (const old of all.slice(HISTORY_MAX)) await deleteAnalysis(old.id);
};
const deleteAnalysis = (id) => store("readwrite", (s) => s.delete(id));
const clearAnalyses = () => store("readwrite", (s) => s.clear());
const listAnalyses = async () => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction("analyses").objectStore("analyses").getAll();
    req.onsuccess = () => resolve(req.result.sort((a, b) => b.created_at.localeCompare(a.created_at)));
    req.onerror = () => reject(req.error);
  });
};

/* ---------- progreso ---------- */
function setSteps(names) {
  const ol = $("steps");
  ol.replaceChildren(...names.map((n, i) => el("li", { id: `step-${i}`, "data-state": "pending" }, n, " ", el("span", { class: "state", text: "(pendiente)" }))));
}
function markStep(i, state, label) {
  const li = $(`step-${i}`);
  if (!li) return;
  li.dataset.state = state;
  li.querySelector(".state").textContent = state === "done" ? "(hecho)" : state === "active" ? "(en curso)" : `(${label || state})`;
  $("progress-live").textContent = `${li.firstChild.textContent}: ${li.querySelector(".state").textContent}`;
}

/** Barra de espera visible con afirmaciones hechas y tiempo estimado restante. */
function showProgressBar(done, total, secondsLeft) {
  const bar = $("progress-bar");
  if (!bar) return;
  bar.max = Math.max(total, 1);
  bar.value = done;
  $("progress-text").textContent = total
    ? `${done} de ${total} afirmaciones comprobadas${secondsLeft === null ? " · calculando el tiempo…" : secondsLeft > 0 ? ` · quedan unos ${secondsLeft} s` : ""}`
    : "";
}

/* ---------- análisis ---------- */
let current = null;
/** Comprobaciones simultáneas: equilibrio entre rapidez y límites del proveedor de IA. */
const ASSESS_CONCURRENCY = 2;

/** Ejecuta fn sobre los elementos con un máximo de n a la vez. */
async function runPool(items, n, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

async function runAnalysis(evt) {
  evt.preventDefault();
  const errorBox = $("form-error");
  errorBox.hidden = true;
  const text = $("text").value.trim();
  const problems = [];
  if (text.length < 20) problems.push("Escribe o pega un texto de al menos 20 caracteres.");
  if (text.length > MAX_CHARS) problems.push("El texto supera 20.000 caracteres.");
  if (!$("ack").checked) problems.push("Marca la casilla del aviso sobre datos personales.");
  if (turnstileWidget !== null && !turnstileToken) problems.push("Espera unos segundos a que termine la comprobación de seguridad (anti-bots) y vuelve a pulsar «Analizar».");
  if (turnstileFailed) problems.push("No se pudo completar la comprobación de seguridad. Recarga la página; si usas un bloqueador de anuncios, desactívalo para esta web.");
  if (problems.length) {
    errorBox.textContent = problems.join(" ");
    errorBox.hidden = false;
    errorBox.focus?.();
    return;
  }

  // Modo aula: primero la clase vota (Predice); el análisis empieza con «Comprobar ahora».
  if (aula.on && !aula.ready) {
    showPredict(text);
    return;
  }
  aula.ready = false;
  $("aula-reflect").hidden = true;
  $("delete-status").replaceChildren();

  const country = $("country").value;
  const reference_date = $("refdate").value || undefined;
  analysisAbort = new AbortController();
  const slowTimer = setTimeout(() => { $("progress-slow").hidden = false; }, 30_000);
  $("progress-slow").hidden = true;
  $("submit").disabled = true;
  $("results").hidden = true;
  $("progress").hidden = false;
  setSteps(["Extrayendo afirmaciones", "Buscando verificaciones previas y estadísticas oficiales", "Comparando fuentes (reglas e IA)", "Preparando el informe"]);
  try {
    markStep(0, "active");
    const mode = document.querySelector('input[name="input-type"]:checked')?.value;
    const art = mode === "url" ? currentArticle : null;
    const headline = guessHeadline(text, art);
    const ex = await api("/claims/extract", { text, country, reference_date, personal_data_ack: true, turnstile_token: turnstileToken ?? undefined, headline });
    if (turnstileWidget !== null && turnstileWidget !== -1) { window.turnstile?.reset(turnstileWidget); turnstileToken = null; }
    markStep(0, "done");
    markStep(1, "active");
    current = {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      input: {
        text, country, reference_date: reference_date ?? null,
        article: currentArticle && document.querySelector('input[name="input-type"]:checked')?.value === "url"
          ? { ...currentArticle, text: undefined } : null,
      },
      extraction: ex,
      assessments: [],
      pending: true,
    };
    // Resultados por partes: se muestran las afirmaciones en cuanto hay datos,
    // y cada tarjeta se completa cuando termina su comprobación.
    renderResults(current, { focus: true });
    const claims = ex.claims;
    let done = 0;
    const t0 = performance.now();
    showProgressBar(0, claims.length, null);
    await runPool(claims, ASSESS_CONCURRENCY, async (claim) => {
      let result;
      try {
        const context = art ? { published_at: art.published_at ?? null, modified_at: art.modified_at ?? null } : undefined;
        // Prensa (GDELT) consultada desde este navegador; si falla, la consulta el servidor.
        //    (En modo demostración el servidor no busca prensa: no se consulta.)
        const news_hint = ex.versions?.mode === "live" ? await newsHintsFor(claim, { signal: analysisAbort?.signal }) : null;
        result = await api("/claims/assess", { claim, country, reference_date, context, ...(news_hint ? { news_hint } : {}) });
      } catch (e) {
        if (analysisAbort?.signal.aborted) throw e;
        result = { claim_id: claim.id, error: e.message };
      }
      current.assessments.push(result);
      done++;
      $("progress-live").textContent = `Comprobada ${done} de ${claims.length}`;
      const perClaim = (performance.now() - t0) / done;
      showProgressBar(done, claims.length, Math.round((perClaim * (claims.length - done)) / ASSESS_CONCURRENCY / 1000));
      renderResults(current, { focus: false });
    });
    current.pending = false;
    // Se guarda en el orden de las afirmaciones, no en el de llegada.
    const order = new Map(claims.map((c, i) => [c.id, i]));
    current.assessments.sort((a, b) => (order.get(a.claim_id) ?? 0) - (order.get(b.claim_id) ?? 0));
    markStep(1, "done");
    markStep(2, "done");
    markStep(3, "active");
    await saveAnalysis(current).catch(() => {});
    markStep(3, "done");
    $("progress").hidden = true;
    renderResults(current, { focus: false });
    $("progress-live").textContent = `Análisis terminado. Resultado: ${current?.assessments?.map((x) => verdictOf(x.final).word).join(", ") ?? ""}.`;
    renderHistory();
  } catch (e) {
    $("progress").hidden = true;
    if (analysisAbort?.signal.aborted) {
      // Cancelado por la persona: se vuelve al formulario con el texto intacto.
      current = null;
      $("results").hidden = true;
      showForm(true);
      errorBox.textContent = "Análisis cancelado. Tu texto sigue en el cuadro.";
      errorBox.hidden = false;
      $("text").focus();
    } else {
      if ($("form").hidden) showForm(true);
      errorBox.textContent = `No se pudo completar el análisis. ${e.message}`;
      errorBox.hidden = false;
    }
  } finally {
    clearTimeout(slowTimer);
    $("progress-slow").hidden = true;
    analysisAbort = null;
    $("submit").disabled = false;
    if (aula.on && current && !current.pending) renderReflect(current);
  }
}

/** Vacía el formulario (texto, enlace, archivos y fecha) sin tocar el historial ni las preferencias. */
function clearInputs() {
  $("text").value = "";
  $("url").value = "";
  $("refdate").value = "";
  for (const id of ["pdf", "image"]) { try { $(id).value = ""; } catch { /* sin archivo */ } }
  $("source-info").replaceChildren();
  $("url-detected").hidden = true;
  $("text").dispatchEvent(new Event("input"));
  const radio = document.querySelector('input[name="input-type"][value="text"]');
  if (radio && !radio.checked) { radio.checked = true; radio.dispatchEvent(new Event("change")); }
}

/* ---------- modo aula: Predice → Comprueba → Reflexiona ---------- */
/** Opciones de voto: pocas y comprensibles; se comparan con el veredicto de VER-ÍA. */
const AULA_OPTIONS = [
  { id: "falso", label: "Es falso o un bulo", keys: ["bulo", "falso"] },
  { id: "matiz", label: "Es engañoso o solo en parte cierto", keys: ["enganoso", "parcialmente_cierto", "mayoritariamente_cierto"] },
  { id: "verdadero", label: "Es verdadero", keys: ["verdadero"] },
  { id: "nosabe", label: "No se puede saber o no es un dato", keys: ["no_verificado", "no_verificable", "en_disputa", "opinion", "prediccion", "humor"] },
];
const aula = { on: false, ready: false, votes: {}, text: "" };

function showPredict(text) {
  aula.text = text;
  aula.votes = Object.fromEntries(AULA_OPTIONS.map((o) => [o.id, 0]));
  $("aula-text").textContent = text.length > 600 ? `${text.slice(0, 600)}…` : text;
  $("aula-votes").replaceChildren(...AULA_OPTIONS.map((o) => {
    const count = el("output", { class: "aula-count", id: `aula-n-${o.id}`, "aria-live": "polite", text: "0" });
    const change = (d) => {
      aula.votes[o.id] = Math.max(0, aula.votes[o.id] + d);
      count.textContent = String(aula.votes[o.id]);
    };
    const minus = el("button", { class: "btn aula-btn", type: "button", "aria-label": `Quitar un voto a «${o.label}»`, text: "−" });
    const plus = el("button", { class: "btn aula-btn", type: "button", "aria-label": `Añadir un voto a «${o.label}»`, text: "+" });
    minus.addEventListener("click", () => change(-1));
    plus.addEventListener("click", () => change(1));
    return el("div", { class: "aula-vote" }, el("span", { class: "aula-label", text: o.label }), minus, count, plus);
  }));
  showForm(false);
  $("results").hidden = true;
  const box = $("aula-predict");
  box.hidden = false;
  box.scrollIntoView({ block: "start" });
  box.focus({ preventScroll: true });
}

/** Veredicto principal: el de la primera afirmación con resultado. */
function mainVerdict(a) {
  const as = a.assessments.find((x) => x.final);
  return as ? verdictOf(as.final) : null;
}

function renderReflect(a) {
  const box = $("aula-reflect");
  const v = mainVerdict(a);
  if (!v) { box.hidden = true; return; }
  const total = Object.values(aula.votes).reduce((x, y) => x + y, 0);
  const right = AULA_OPTIONS.find((o) => o.keys.includes(v.key));
  const hits = right ? aula.votes[right.id] ?? 0 : 0;
  const q1 = el("textarea", { id: "aula-r1", rows: "2" });
  const q2 = el("textarea", { id: "aula-r2", rows: "2" });
  const download = el("button", { class: "btn btn-primary", type: "button", text: "Descargar el resumen de la clase" });
  download.addEventListener("click", () => downloadAulaSummary(a, v, q1.value, q2.value));
  box.replaceChildren(
    el("p", { class: "aula-step", text: "Paso 3 de 3 · Reflexiona" }),
    el("h2", { id: "h-aula-reflect", text: "¿Acertamos?" }),
    el("p", {}, "VER-ÍA concluye: ", el("strong", { text: v.word }), right ? ` (en la votación: «${right.label}»).` : "."),
    total ? el("p", {}, `${hits} de ${total} ${total === 1 ? "voto coincide" : "votos coinciden"} con el resultado (${Math.round((100 * hits) / total)}\u00a0%).`) : el("p", { class: "hint", text: "No se registraron votos." }),
    total ? el("ul", { class: "aula-results" }, AULA_OPTIONS.map((o) => el("li", { class: o === right ? "aula-right" : "" }, `${o.label}: ${aula.votes[o.id] ?? 0}`, o === right ? el("strong", { text: " ← resultado" }) : null))) : null,
    v.basis?.url ? el("p", {}, "Fuente principal: ", extLink(v.basis.url, v.basis.text)) : el("p", { class: "hint", text: "No hay una fuente que lo resuelva por sí sola: revisad juntos las fuentes de cada afirmación." }),
    el("div", { class: "field" }, el("label", { for: "aula-r1", text: "1. ¿Qué pista os hizo dudar (o confiar) antes de comprobarlo?" }), q1),
    el("div", { class: "field" }, el("label", { for: "aula-r2", text: "2. ¿Qué fuente consultaríais la próxima vez antes de compartir algo así?" }), q2),
    el("p", { class: "hint", text: "Las respuestas no se envían ni se guardan: solo quedan en el resumen que descargues." }),
    download);
  box.hidden = false;
}

function downloadAulaSummary(a, v, r1, r2) {
  const lines = [
    "VER-ÍA · Resumen de la sesión en el aula",
    `Fecha: ${new Date().toLocaleDateString("es-ES")}`,
    "",
    "Texto analizado:",
    aula.text,
    "",
    "Votación de la clase (paso 1, Predice):",
    ...AULA_OPTIONS.map((o) => `- ${o.label}: ${aula.votes[o.id] ?? 0}`),
    "",
    `Resultado de VER-ÍA (paso 2, Comprueba): ${v.word}`,
    v.basis?.url ? `Fuente principal: ${v.basis.text} — ${v.basis.url}` : "Sin una fuente que lo resuelva por sí sola.",
    ...a.assessments.filter((x) => x.final).map((x, i) => `Afirmación ${i + 1}: ${verdictOf(x.final).word}`),
    "",
    "Reflexión (paso 3):",
    `1. ¿Qué pista os hizo dudar (o confiar)? ${r1 || "(sin respuesta)"}`,
    `2. ¿Qué fuente consultaríais la próxima vez? ${r2 || "(sin respuesta)"}`,
    "",
    "Herramienta: VER-ÍA, de Nicolás Cendrero Ramos — https://verificaia.nicera.workers.dev",
    "Es una ayuda, no un juez: revisad siempre las fuentes.",
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const link = el("a", { href: URL.createObjectURL(blob), download: `verificaia-aula-${new Date().toISOString().slice(0, 10)}.txt` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5_000);
}

/** Titular: el de la noticia leída o, en un texto pegado, una primera línea corta seguida de más texto. */
function guessHeadline(text, art) {
  if (art?.title) return art.title.slice(0, 400);
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 2 && lines[0].length >= 15 && lines[0].length <= 160 && !/[.:]$/.test(lines[0])) return lines[0];
  return undefined;
}

/* ---------- resultados ---------- */
function showForm(show) {
  $("form").hidden = !show;
  $("analizar").classList.toggle("collapsed", !show);
}
let feedbackReady = false;
function renderResults(a, { focus = true } = {}) {
  $("feedback-box").hidden = !feedbackReady || !!a.pending;
  if (!a.pending) $("progress").hidden = true;
  showForm(false);
  const results = $("results");
  results.hidden = false;
  const demo = a.extraction.versions?.mode === "demo";
  $("demo-banner").hidden = !demo;

  // Ficha de la noticia analizada (si se analizó un enlace).
  $("source-info").replaceChildren(...(a.input.article ? [el("div", { class: "notice" }, articleCard(a.input.article, "Noticia analizada"))] : []));

  // Verificaciones previas encontradas (arriba del todo).
  const prior = [];
  for (const as of a.assessments) {
    for (const ev of as.evidence ?? []) {
      if (ev.kind === "factcheck" && (ev.same_claim === "same" || ev.same_claim === "variant")) prior.push(ev);
    }
  }
  const priorBox = $("prior-checks");
  priorBox.replaceChildren();
  if (prior.length) {
    priorBox.append(
      el("div", { class: "notice notice-info" },
        el("h3", { text: "Ya hay verificaciones publicadas" }),
        el("ul", {}, prior.map((ev) => el("li", {},
          el("strong", { text: ev.source_name }), ": ", ev.rating ?? "sin conclusión", ev.published_at ? ` (${formatDate(ev.published_at)})` : "",
          ev.same_claim === "variant" ? " · afirmación parecida, no idéntica" : "", " · ", extLink(ev.url, "Leer el artículo original")))),
      ),
    );
  }

  // Resumen con contadores por tipo de resultado (icono + texto, no solo color).
  const lim = [...(a.extraction.limitations ?? [])];
  const tally = { ok: 0, bad: 0, warn: 0, neutral: 0, doubt: 0 };
  for (const as of a.assessments) {
    if (!as.final) { tally.neutral++; continue; }
    if (as.final.doubtful) tally.doubt++;
    else tally[TONE[as.final.label] ?? "neutral"]++;
  }
  const n = a.extraction.claims.length;
  const doneCount = a.assessments.length;
  const vSummary = verdictSummary(a);
  const summaryParts = [
    vSummary ?? el("p", { class: "headline", text: headline(a, tally, prior) }),
    el("p", { class: "summary-title" }, el("strong", { text: a.pending
      ? `Comprobando ${plural(n, "afirmación", "afirmaciones")}: ${doneCount} de ${n} terminadas…`
      : `${plural(n, "afirmación analizada", "afirmaciones analizadas")}.` })),
    vSummary ? null : el("ul", { class: "tally" }, Object.entries(tally).filter(([, v]) => v > 0).map(([k, v]) =>
      el("li", { class: `tally-item tone-${k}` }, icon(k === "doubt" ? "warn" : k), el("span", { class: "tally-n", text: String(v) }), " ", TONE_LABEL[k][v === 1 ? 0 : 1]))),
  ];
  if (!a.pending) summaryParts.push(trustLine(a));
  if (!a.pending && a.assessments.some((x) => x.final)) summaryParts.push(listenButton(a));
  const hc = a.extraction.headline_check;
  if (hc && hc.verdict !== "not_evaluable") {
    const tone = hc.verdict === "faithful" ? "ok" : "warn";
    summaryParts.push(el("div", { class: `headline-check tone-${tone}` }, icon(tone),
      el("div", {},
        el("p", {}, el("strong", { text: `Titular: ${hc.title}` })),
        el("p", { class: "hint" }, "«", hc.headline, "»"),
        hc.explanation ? el("p", { text: hc.explanation }) : null,
        hc.exaggerations?.length ? el("p", { text: `Exageraciones: ${hc.exaggerations.join("; ")}` }) : null,
        hc.omissions?.length ? el("p", { text: `Omisiones: ${hc.omissions.join("; ")}` }) : null,
        hc.body_quote ? el("p", {}, "El texto dice: ", el("q", { text: hc.body_quote })) : null,
        hc.techniques?.length ? el("p", { class: "hint", text: `Recursos detectados: ${hc.techniques.map((t) => t.name.toLowerCase()).join(", ")}.` }) : null)));
  }
  if (lim.length) summaryParts.push(el("p", { class: "hint" }, el("strong", { text: "Limitaciones: " }), lim.join(" ")));
  summaryParts.push(readingGuide());
  // Sin huecos: un elemento vacío (null) no debe aparecer como texto «null».
  $("summary").replaceChildren(...summaryParts.filter(Boolean));
  $("summary").setAttribute("aria-busy", a.pending ? "true" : "false");
  if (a.pending) { for (const id of ["btn-share", "share-instagram", "share-image", "share-copy"]) if ($(id)) $(id).disabled = true; } else updateShareLinks();
  // El informe se genera desde el historial: solo cuando el análisis está terminado y guardado.
  $("btn-informe").hidden = !!a.pending;
  $("btn-informe").href = `/informe?id=${encodeURIComponent(a.id)}`;

  // Tarjetas
  const byId = new Map(a.assessments.map((x) => [x.claim_id, x]));
  updateClaimList(a, byId);
  const v = a.extraction.versions ?? {};
  $("versions").textContent = `pipeline ${v.pipeline}, reglas ${v.policy}, IA ${v.llm}, modo ${v.mode}`;
  if (focus) results.focus();
}

/**
 * Actualiza solo las tarjetas que cambian: mientras llegan resultados, no se
 * cierran los detalles abiertos ni se pierde el foco del teclado o del lector.
 */
function updateClaimList(a, byId) {
  const list = $("claims");
  const claims = a.extraction.claims;
  const sameAnalysis = list.dataset.analysis === a.id && list.children.length === claims.length;
  if (!sameAnalysis) {
    list.dataset.analysis = a.id;
    list.replaceChildren(...claims.map((c, i) => claimNode(c, byId.get(c.id), i, claims.length)));
    return;
  }
  claims.forEach((c, i) => {
    const as = byId.get(c.id);
    const old = list.children[i];
    if (old.dataset.state !== claimState(as)) old.replaceWith(claimNode(c, as, i, claims.length));
  });
}
const claimState = (as) => (!as ? "pending" : as.error ? "error" : "done");
function claimNode(c, as, i, total) {
  const li = renderClaim(c, as, i + 1, total);
  li.dataset.state = claimState(as);
  return li;
}

const PLAUS_TEXT = {
  impossible: ["bad", "Contradice la ciencia básica"],
  very_unlikely: ["warn", "Muy improbable según la ciencia"],
  satire: ["neutral", "Parece humor o sátira"],
};
/** Recuadro «Sentido común y ciencia», con los artículos académicos que lo respaldan. */
function plausibilityBox(p) {
  if (!p || !PLAUS_TEXT[p.category]) return null;
  const [tone, title] = PLAUS_TEXT[p.category];
  return el("div", { class: `science-box tone-${tone}` },
    el("p", { class: "science-title" }, icon(tone), el("strong", { text: `Sentido común y ciencia: ${title}` })),
    p.principle ? el("p", { class: "science-principle", text: p.principle }) : null,
    p.backing?.length
      ? el("div", {},
          el("p", { class: "hint", text: `Respaldo académico (${p.backing.length === 1 ? "1 artículo" : `${p.backing.length} artículos`} con cita literal de su resumen):` }),
          el("ul", { class: "science-list" }, p.backing.map((b) => el("li", {},
            el("q", { text: b.quote }), " — ", extLink(b.url, b.title), el("span", { class: "hint", text: ` · ${b.source_name}` })))))
      : p.category === "impossible"
        ? el("p", { class: "hint", text: p.searched ? "No se encontró respaldo académico con cita literal: este aviso no se usa para el resultado." : "No se pudo consultar las bases académicas: este aviso no se usa para el resultado." })
        : null,
    p.databases?.length ? el("p", { class: "hint", text: `Bases académicas consultadas: ${p.databases.join(", ")}.` }) : null);
}

/** Señales de confianza: quién está detrás, qué se consultó y cuándo, método y correcciones. */
function trustLine(a) {
  const services = new Set();
  let failed = 0;
  for (const as of a.assessments) {
    for (const c of [...(as.engines?.documentary?.checks ?? []), ...(as.engines?.common_sense?.checks ?? [])]) {
      if (c.status === "con_resultados" || c.status === "sin_resultados") services.add(c.service.replace(/\s*\(.*\)$/, ""));
      if (c.status === "error" || c.status === "limite") failed++;
    }
  }
  const when = new Date(a.created_at).toLocaleString("es-ES", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return el("ul", { class: "trust-line", "aria-label": "Datos de este análisis" },
    el("li", {}, el("strong", { text: "Quién está detrás: " }), "proyecto personal y gratuito de Nicolás Cendrero Ramos"),
    el("li", {}, el("strong", { text: "Consultado: " }), services.size ? `${plural(services.size, "fuente o servicio", "fuentes o servicios")} el ${when}` : `el ${when}`,
      failed ? ` (${plural(failed, "consulta no respondió", "consultas no respondieron")})` : ""),
    el("li", {}, el("a", { href: "/metodo.html", text: "Cómo funciona" }), " · ", el("a", { href: "/correcciones.html", text: "Política de correcciones" }), " · ", el("a", { href: "/calidad.html", text: "Calidad y cumplimiento" })));
}

/** Resumen con las palabras del veredicto: «1 Bulo · 2 No verificado». */
/* ---------- Valoración global del texto ----------
 * Un texto (noticia, mensaje, publicación) puede contener varias afirmaciones
 * con resultados distintos. La valoración global resume el conjunto: basta con
 * un bulo o un dato falso para que el texto presente desinformación. Se usa el
 * sentido de la Comisión Europea («información verificablemente falsa o
 * engañosa»); VER-ÍA no juzga la intención de quien lo escribe o lo comparte.
 */
/** Valoración del texto completo; si el enlace es de un verificador, se dice que es una verificación (3.1). */
function textAssessment(a, keys) {
  const art = a.input?.article;
  if (art?.is_factcheck_site) {
    return { key: "pagina_verificacion", tone: "info", word: "Es una verificación publicada",
      why: `Esta página es de un verificador${art.site_name ? ` (${art.site_name})` : ""}. Las afirmaciones marcadas como «Bulo» o «Falso» suelen ser el bulo que la página desmiente, no lo que el verificador sostiene.`,
      advice: "Para comprobar un bulo, pega el mensaje o la publicación que te ha llegado." };
  }
  return globalAssessment(keys);
}

function verdictSummary(a) {
  if (a.pending || !a.assessments.length || a.assessments.some((x) => !x.final)) return null;
  const rows = a.assessments.map((as, i) => {
    const raw = verdictOf(as.final);
    const v = window.VerificaIAi18n?.verdict(raw) ?? raw;
    const claim = a.extraction.claims.find((c) => c.id === as.claim_id);
    return { n: i + 1, key: raw.key, v, text: claim?.claim_text ?? "" };
  });
  const g = textAssessment(a, rows.map((r) => r.key));
  const total = rows.length;
  const short = (t) => (t.length > 110 ? `${t.slice(0, 107)}…` : t);
  return el("div", { class: `verdict-summary global global-${g.tone}`, "data-global": g.key },
    el("p", { class: "headline" }, `${tr("summary.global", "Valoración del texto:")} `, el("strong", { class: `vs-${g.tone}`, text: tr(`g.${g.key}`, g.word) })),
    el("p", { class: "global-why", text: g.why }),
    el("p", { class: "global-advice" }, el("span", { "aria-hidden": "true", text: "→ " }), g.advice),
    total > 1
      ? el("div", { class: "claim-breakdown" },
        el("p", { class: "breakdown-title", text: `El texto contiene ${total} afirmaciones comprobadas por separado:` }),
        el("ol", {}, rows.map((r) => el("li", {},
          el("a", { href: `#afirmacion-${r.n}` }, el("strong", { class: `vs-${r.v.tone}`, text: r.v.word }), ` — «${short(r.text)}»`)))))
      : null,
    el("details", { class: "global-help" },
      el("summary", { text: "¿Qué significa esta valoración?" }),
      el("p", {}, "VER-ÍA separa el texto en ", el("strong", { text: "afirmaciones" }), ": cada dato o hecho que se puede comprobar por separado. Cada una tiene su propio resultado (Bulo, Falso, Engañoso, Verdadero, No verificado…), con sus fuentes, más abajo."),
      el("p", {}, "La ", el("strong", { text: "valoración del texto" }), " resume el conjunto: si al menos una afirmación es un bulo o un dato falso, el texto ", el("strong", { text: "contiene desinformación" }), ", aunque el resto sea cierto, porque mezclar datos ciertos con uno falso hace más creíble el engaño."),
      el("p", {}, "Usamos «desinformación» como la Comisión Europea: información verificablemente falsa o engañosa. Quien la difunde a propósito para engañar desinforma; quien la comparte creyendo que es cierta difunde, sin querer, ", el("em", { text: "información errónea" }), ". VER-ÍA no puede saber la intención de nadie: evalúa el contenido, no a las personas."),
      el("p", {}, el("a", { href: "/aprende.html#desinformacion", text: "Más sobre desinformación, bulos e información errónea" }))),
    rows.some((r) => r.key === "no_verificado")
      ? el("p", { class: "hint", text: "«No verificado» no significa falso: significa que no se han encontrado pruebas suficientes. No lo compartas hasta comprobarlo." }) : null);
}

/* ---------- «Escuchar el resultado» (voz del propio navegador; nada sale del dispositivo) ---------- */
const VOICE_LANG = { es: "es-ES", ca: "ca-ES", gl: "gl-ES", eu: "eu-ES", en: "en-GB" };
const plainText = (t) => String(t ?? "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/VER-ÍA/g, "Ver-ía").replace(/\s+/g, " ").trim();

/** Texto que se lee: para cada afirmación, qué dice, el resultado, por qué, en qué se apoya y qué hacer. */
function spokenResult(a) {
  const parts = ["Resultado de Ver-ía."];
  const finals = a.assessments.filter((x) => x.final);
  if (finals.length) {
    const g = textAssessment(a, finals.map((x) => verdictOf(x.final).key));
    parts.push(`Valoración del texto: ${g.word}. ${g.why}`);
  }
  finals.forEach((as, i) => {
    const claim = a.extraction.claims.find((c) => c.id === as.claim_id);
    const v = window.VerificaIAi18n?.verdict(verdictOf(as.final)) ?? verdictOf(as.final);
    if (finals.length > 1) parts.push(`Afirmación ${i + 1}.`);
    if (claim) parts.push(`Dice: ${plainText(claim.claim_text)}.`);
    parts.push(`Resultado: ${plainText(v.word)}.`, plainText(v.sentence));
    const basis = verdictOf(as.final).basis;
    if (basis?.text) parts.push(`${plainText(basis.text)}${basisDate(basis.date)}.`);
    if (v.advice) parts.push(plainText(v.advice));
  });
  parts.push("Es una ayuda, no un juez: revisa siempre las fuentes.");
  return parts.join(" ").replace(/\.\./g, ".");
}

function listenButton(a) {
  if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return null;
  const label = tr("listen", "Escuchar el resultado");
  const btn = el("button", { class: "btn btn-listen", type: "button", "aria-pressed": "false" },
    el("span", { "aria-hidden": "true", text: "🔊 " }), el("span", { class: "listen-label", text: label }));
  const reset = () => { btn.setAttribute("aria-pressed", "false"); btn.querySelector(".listen-label").textContent = label; };
  btn.addEventListener("click", () => {
    const synth = window.speechSynthesis;
    if (synth.speaking) { synth.cancel(); reset(); return; }
    const u = new SpeechSynthesisUtterance(spokenResult(a));
    const lang = VOICE_LANG[document.documentElement.lang] ?? "es-ES";
    u.lang = lang;
    const voice = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith(lang.slice(0, 2)));
    if (voice) u.voice = voice;
    u.rate = 0.95;
    u.onend = reset;
    u.onerror = reset;
    synth.cancel();
    synth.speak(u);
    btn.setAttribute("aria-pressed", "true");
    btn.querySelector(".listen-label").textContent = tr("listen.stop", "Parar la lectura");
  });
  return el("p", { class: "listen no-print" }, btn);
}

/** Frase de resultado principal, en lenguaje claro. */
function headline(a, tally, prior) {
  const n = a.extraction.claims.length;
  if (n === 0) return "No hemos encontrado afirmaciones que se puedan comprobar en este texto.";
  if (a.pending && a.assessments.length === 0) return "Comprobando las afirmaciones…";
  const verifiers = new Set(prior.map((p) => p.source_name)).size;
  if (tally.bad > 0) {
    const base = tally.bad === n ? (n === 1 ? "Es falso según las fuentes" : "Todo lo comprobado es falso según las fuentes")
      : `${tally.bad} de ${n} ${n === 1 ? "afirmación es falsa" : "afirmaciones son falsas"} según las fuentes`;
    return verifiers ? `${base}. Ya ${verifiers === 1 ? "lo había desmentido 1 verificador" : `lo habían desmentido ${verifiers} verificadores`}.` : `${base}.`;
  }
  if (tally.warn > 0) return `Cuidado: ${plural(tally.warn, "afirmación engaña o está en disputa", "afirmaciones engañan o están en disputa")}.`;
  if (tally.ok === n) return n === 1 ? "Las fuentes lo confirman." : "Las fuentes confirman todo lo comprobado.";
  if (tally.ok > 0) return `${tally.ok} de ${n} ${n === 1 ? "afirmación está confirmada" : "afirmaciones están confirmadas"}; del resto no hay pruebas suficientes.`;
  if (tally.doubt > 0) return "Solo hemos encontrado fuentes dudosas: no se puede confirmar ni desmentir.";
  if (a.assessments.some((x) => x.engines?.joint?.extraordinary)) return "Hay afirmaciones extraordinarias: no se pueden dar por falsas ni por ciertas sin más pruebas.";
  return "No hay pruebas suficientes para confirmarlo ni desmentirlo.";
}

const EASY_TEXT = {
  supported: "Es verdad. Las fuentes oficiales o los verificadores lo confirman.",
  refuted: "Es falso. Las fuentes dicen lo contrario.",
  misleading: "Engaña. Tiene algo de verdad, pero cambia o esconde datos importantes.",
  unproven: "No hay pruebas. No hemos encontrado datos que lo demuestren.",
  disputed: "No está claro. Las fuentes serias no se ponen de acuerdo.",
  outdated: "Ya no es verdad. Fue cierto antes, pero ha cambiado.",
  satire: "Es una broma. No es una noticia de verdad.",
  opinion: "Es una opinión. No se puede decir si es verdad o mentira.",
  prediction: "Habla del futuro. Todavía no se puede comprobar.",
  unverifiable: "No se puede comprobar. Es demasiado general.",
  insufficient: "No lo sabemos. No tenemos datos suficientes.",
};
const PLAIN_BY_LABEL = {
  supported: "Las fuentes lo confirman", refuted: "Las fuentes lo contradicen", misleading: "Tiene parte de verdad, pero engaña",
  unproven: "No hemos encontrado pruebas", disputed: "Las fuentes fiables no se ponen de acuerdo", outdated: "Fue cierto, pero ya no",
  satire: "Es humor, no una noticia", opinion: "Es una opinión, no un dato", prediction: "Habla del futuro; no se puede comprobar aún",
  unverifiable: "No se puede comprobar con datos", insufficient: "No tenemos datos suficientes para decir nada",
};
const GUIDE = [
  ["danger", "Bulo", "Se ha desmentido (verificadores o ciencia). No lo compartas."],
  ["danger", "Falso", "Los datos oficiales dicen otra cosa."],
  ["warning", "Engañoso", "Tiene algo de verdad, pero exagera, le falta contexto o está desfasado."],
  ["neutral", "No verificado", "No hay pruebas suficientes ni a favor ni en contra. No significa falso: espera a comprobarlo."],
  ["success", "Verdadero", "Fuentes fiables lo confirman."],
  ["warning", "En disputa", "Fuentes fiables dicen cosas distintas."],
  ["info", "Opinión, Predicción o Humor", "No son hechos que se puedan declarar verdaderos o falsos."],
];
function readingGuide() {
  return el("details", { class: "guide" },
    el("summary", { text: "Cómo leer este resultado" }),
    el("p", { text: "Cada afirmación del texto recibe una de estas palabras. VER-ÍA es una ayuda: revisa siempre las fuentes antes de compartir." }),
    el("ul", { class: "guide-list" }, GUIDE.map(([tone, word, txt]) =>
      el("li", {}, icon(TONE_ICON[tone]), el("strong", { class: `vs-${tone}`, text: `${word}: ` }), txt))),
    el("p", { class: "hint" }, "«Fuente dudosa»: la única fuente que se pronuncia no es fiable y no se ha usado como prueba. «Provisional»: tema sensible o pruebas incompletas; consúltalo con profesionales."));
}

/* ---------- tres paneles: sentido común, verificación documental, conclusión conjunta ---------- */
const ENGINE_ICON = {
  // Bombilla: sentido común · Documento con lupa: verificación · Balanza: conclusión.
  m1: ["path:M9 18h6M10 21h4", "path:M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"],
  m2: ["path:M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5", "path:M14 3v5h5v3", "circle:16.5,16.5,3", "path:M18.7 18.7 21 21"],
  m3: ["path:M12 3v18M7 21h10M5 7h14", "path:M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"],
};
function engineIcon(kind) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "engine-icon");
  for (const sh of ENGINE_ICON[kind]) {
    const [type, data] = sh.split(":");
    const n = document.createElementNS(SVG_NS, type);
    if (type === "circle") { const [cx, cy, r] = data.split(","); n.setAttribute("cx", cx); n.setAttribute("cy", cy); n.setAttribute("r", r); }
    else n.setAttribute("d", data);
    n.setAttribute("fill", "none"); n.setAttribute("stroke", "currentColor"); n.setAttribute("stroke-width", "1.8");
    n.setAttribute("stroke-linecap", "round"); n.setAttribute("stroke-linejoin", "round");
    svg.append(n);
  }
  return svg;
}
const M1_TONE = { compatible: "ok", plausible_unproven: "neutral", extraordinary: "warn", contradicts_established: "bad", logically_impossible: "bad", not_evaluable: "neutral" };
const CHECK_TEXT = {
  con_resultados: "con resultados", sin_resultados: "sin resultados", no_ejecutada: "no ejecutada",
  error: "no se pudo consultar", limite: "límite del servicio gratuito", no_aplica: "no aplicable",
};
const RELATION_LABEL = { coincidencia: "coincidencia", coincidencia_parcial: "coincidencia parcial", desacuerdo: "desacuerdo", no_evaluable: "no evaluable (falta información para comparar)" };
const CONFIDENCE_LEVEL = { alta: "alto", media: "medio", baja: "bajo" };
const PERTINENCE_TEXT = {
  demuestra: "Respalda directamente", contradice: "Contradice directamente", contexto: "Aporta contexto",
  respaldo_provisional: "Respaldo provisional (no es una verificación primaria)",
  relacionada_insuficiente: "Relacionada, pero no la demuestra", irrelevante: "Irrelevante (no se usa)",
};
const CORRESPONDENCE_TEXT = {
  misma_afirmacion: "Trata la misma afirmación", afirmacion_similar: "Afirmación parecida, no idéntica: no prueba el contenido exacto",
  contenido_relacionado: "Contenido relacionado (mismo tema)", otro_hecho: "Otro hecho (cambia fecha, lugar, protagonista, cifra o sentido)", contexto: "Contexto general", irrelevante: "No trata de esta afirmación",
};
const EV_TYPE = { directa: "Evidencia directa", indirecta: "Evidencia indirecta", contexto: "Contexto complementario", no_comprobada: "No comprobada" };
const list = (items, cls) => (items?.length ? el("ul", { class: cls ?? "" }, items.map((x) => el("li", { text: x }))) : null);
const block = (title, ...content) => (content.some(Boolean) ? el("div", { class: "panel-block" }, el("h5", { text: title }), ...content) : null);

function panel(kind, num, name, tone, result, indicators, ...details) {
  const id = `p-${kind}-${Math.random().toString(36).slice(2, 8)}`;
  return el("section", { class: `panel panel-${kind}`, "aria-labelledby": id },
    el("header", { class: "panel-head" }, engineIcon(kind),
      el("div", {},
        el("h4", { id }, el("span", { class: "panel-num", text: `${num} · ` }), name),
        el("p", { class: `panel-result tone-${tone}` }, icon(tone), el("span", { text: result })))),
    indicators?.length ? el("ul", { class: "indicators" }, indicators.map(([k, v, warn]) => el("li", { class: warn ? "ind-pending" : "ind-ok" }, el("span", { class: "visually-hidden", text: warn ? "Pendiente: " : "Disponible: " }), el("strong", { text: `${k}: ` }), v))) : null,
    el("details", { class: "panel-more" }, el("summary", { text: "Ver explicación" }), ...details));
}

function panelCommonSense(m) {
  const tone = M1_TONE[m.category] ?? "neutral";
  const ind = [
    ["Razonamiento", m.evaluated_by === "ia_y_reglas" ? "IA y reglas lógicas" : m.evaluated_by === "solo_reglas" ? "solo reglas lógicas (IA no disponible)" : "no evaluado", m.evaluated_by === "solo_reglas"],
  ];
  if (m.category === "extraordinary" || m.category === "contradicts_established") {
    const failed = (m.limitations ?? []).some((l) => /bases académicas/.test(l));
    ind.push(["Respaldo académico", m.searched ? (m.backing.length ? `${m.backing.length} con cita comprobada` : "sin cita que lo respalde") : failed ? "no se pudo consultar" : "búsqueda no realizada", !m.backing.length]);
  }
  if (m.context?.length) ind.push(["Contexto", `${m.context.length} ${m.context.length === 1 ? "referencia" : "referencias"}`, false]);
  return panel("m1", 1, "Sentido común", tone, m.title, ind,
    m.explanation ? el("p", { text: m.explanation }) : null,
    m.principle ? block("Conocimiento en juego", el("p", { text: m.principle })) : null,
    block("Contradicciones detectadas", list(m.contradictions)),
    block("Excepciones posibles", list(m.exceptions)),
    block("Explicaciones alternativas a descartar", list(m.alternative_explanations)),
    m.backing?.length ? block("Respaldo académico (cita literal comprobada)", el("ul", {}, m.backing.map((b) => el("li", {}, el("q", { text: b.quote }), " — ", extLink(b.url, b.title), el("span", { class: "hint", text: ` · ${b.source_name}` }))))) : null,
    m.context?.length ? block("Contexto complementario", el("ul", {}, m.context.map((x) => el("li", {}, x.quote ? el("q", { text: x.quote }) : null, " — ", extLink(x.url, `${x.source_name}: ${x.title}`))))) : null,
    block("Limitaciones del razonamiento", list([...(m.limitations ?? []), "El sentido común orienta, pero no demuestra: un hecho improbable puede ser real y uno razonable puede no haber ocurrido."])),
    m.domains?.length ? el("p", { class: "hint", text: `Áreas de conocimiento: ${m.domains.join(", ")}.` }) : null);
}

function panelDocumentary(d, as) {
  const tone = TONE[d.label] ?? "neutral";
  const counts = { ok: 0, empty: 0, fail: 0 };
  for (const c of d.checks) {
    if (c.status === "con_resultados") counts.ok++;
    else if (c.status === "sin_resultados") counts.empty++;
    else if (c.status === "error" || c.status === "limite" || c.status === "no_ejecutada") counts.fail++;
  }
  const t = d.temporal;
  const temporalRows = t ? [
    ["Fecha del acontecimiento", t.event_period], ["Fecha de publicación", t.published_at ? formatDate(t.published_at) : null],
    ["Fecha de actualización", t.modified_at ? formatDate(t.modified_at) : null], ["Periodo de los datos", t.data_period],
    ["Último dato disponible", t.current_period], ["Cuando se publicó", t.at_publication], ["Vigencia actual", t.current],
  ].filter(([, v]) => v) : [];
  return panel("m2", 2, "Verificación documental", d.provisional && tone !== "neutral" ? "warn" : tone, `${d.title}${d.provisional && tone !== "neutral" ? " (provisional)" : ""}`,
    [["Servicios con resultados", String(counts.ok), false], ["Sin resultados", String(counts.empty), false], ["No consultados o con error", String(counts.fail), counts.fail > 0], ["Orígenes independientes", String(d.independent_origins), d.independent_origins === 0]],
    el("p", { text: d.summary }),
    block("Confirmaciones", list(d.confirmations)),
    block("Desmentidos", list(d.refutations)),
    d.origin_groups?.some((g) => g.length > 1) ? block("Fuentes del mismo origen", el("p", { class: "hint", text: "Estas fuentes parecen repetir la misma información, así que cuentan como un único origen:" }), list(d.origin_groups.filter((g) => g.length > 1).map((g) => g.join(", ")))) : null,
    temporalRows.length ? block("Contexto temporal", el("dl", { class: "temporal" }, temporalRows.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })])), t.note ? el("p", { class: "hint", text: t.note }) : null) : null,
    block("Servicios consultados", el("ul", { class: "checks" }, d.checks.map((c) => el("li", { class: `check-${c.status}` }, el("strong", { text: `${c.service}: ` }), CHECK_TEXT[c.status] ?? c.status, c.detail ? el("span", { class: "hint", text: ` (${c.detail})` }) : null)))),
    block("Limitaciones de la búsqueda", list(d.search_limitations)),
    as.verifier_links?.length ? block("Buscar tú en verificadores", el("ul", {}, as.verifier_links.map((l) => el("li", {}, extLink(l.url, `Buscar en ${l.name}`))))) : null,
    el("p", { class: "hint", text: `Dentro de este motor, reglas e IA: ${d.agreement}.` }));
}

function panelJoint(j, as) {
  const tone = as.final.doubtful ? "warn" : TONE[j.label] ?? "neutral";
  return panel("m3", 3, "Conclusión conjunta", tone, j.title,
    [["Veredicto", verdictOf(as.final).word, false],
      ["Relación entre motores", RELATION_LABEL[j.relation?.state] ?? (j.engines === "coinciden" ? "coincidencia" : j.engines === "discrepan" ? "desacuerdo" : j.engines === "se_complementan" ? "coincidencia parcial" : "no evaluable"), (j.relation?.state ?? j.engines) === "desacuerdo" || j.engines === "discrepan"],
      ["Grado de confianza", `${CONFIDENCE_LEVEL[j.confidence] ?? j.confidence}${j.provisional ? ", provisional" : ""}`, j.confidence === "baja"],
      ["Aspectos desconocidos", String(j.unknowns.length), j.unknowns.length > 0]],
    el("p", {}, el("strong", { text: j.case_text }), ". ", j.relation?.text ?? j.engines_text),
    block("Por qué este grado de confianza", list(j.confidence_basis)),
    block("Argumentación", list(j.argument)),
    block("Evidencias determinantes", list(j.determinant)),
    block("Lo que todavía no se sabe", list(j.unknowns)),
    block("Recomendaciones para seguir comprobando", list(j.recommendations)),
    as.what_would_change ? block("Qué podría cambiar esta conclusión", el("p", { text: as.what_would_change })) : null,
    el("p", { class: "hint", text: "El grado de confianza es cualitativo (alto, medio o bajo) y se justifica con las evidencias: no es una probabilidad de veracidad y todavía no está calibrado con casos revisados por verificadores profesionales." }));
}

function traceTable(c, as) {
  const rows = as.evidence ?? [];
  if (!rows.length) return el("p", { class: "hint", text: "No hay evidencias asociadas a esta afirmación." });
  return el("div", { class: "table-wrap" }, el("table", { class: "trace" },
    el("caption", { text: "Tabla de trazabilidad: cada evidencia con su fuente y su valoración" }),
    el("thead", {}, el("tr", {}, ["Afirmación", "Evidencia", "Fuente", "Fecha", "Correspondencia y pertinencia", "Valoración"].map((h) => el("th", { scope: "col", text: h })))),
    el("tbody", {}, rows.map((e, i) => el("tr", {},
      i === 0 ? el("td", { rowspan: String(rows.length), text: c.claim_text }) : null,
      el("td", {}, e.quote && e.kind !== "statistic" ? el("q", { text: e.quote }) : e.stat?.explanation ?? e.title),
      el("td", {}, extLink(e.url, e.source_name), el("br"), el("span", { class: "hint", text: e.specialization ?? "" })),
      el("td", { text: e.data?.period ?? (e.published_at ? formatDate(e.published_at) : "—") }),
      el("td", {}, el("strong", { text: PERTINENCE_TEXT[e.pertinence] ?? "—" }), el("br"), el("span", { class: "hint", text: CORRESPONDENCE_TEXT[e.correspondence] ?? "" }),
        e.claim_part ? el("p", { class: "hint" }, "Parte de la afirmación: «", e.claim_part, "»") : null),
      el("td", {}, el("strong", { text: EV_TYPE[e.evidence_type] ?? "—" }), el("br"), e.role ?? STANCE_TEXT[e.stance],
        el("br"), el("span", { class: "hint", text: `Calidad ${e.quality ?? "—"}${e.reliability?.level === "dudosa" ? " · fuente dudosa" : e.reliability?.level === "no_evaluada" ? " · fuente no evaluada" : ""}` }),
        e.quality_reasons?.length ? el("details", { class: "info-tip" }, el("summary", {}, el("span", { "aria-hidden": "true", text: "ⓘ" }), el("span", { class: "visually-hidden", text: "Por qué" })), list(e.quality_reasons)) : null))))));
}

function learnBox(l) {
  if (!l) return null;
  return el("details", { class: "more learn-box" },
    el("summary", { text: "Aprende a detectar este bulo" }),
    block("Qué puede inducir a error", list(l.elements)),
    l.techniques?.length ? block("Técnicas de desinformación que aparecen", el("ul", {}, l.techniques.map((t) => el("li", {}, el("strong", { text: `${t.name}: ` }), t.why)))) : null,
    block("Qué conocimientos permiten cuestionarla", list(l.knowledge)),
    block("Cómo comprobarla por tu cuenta", el("ol", {}, l.steps.map((x) => el("li", { text: x })))),
    el("p", { class: "hint", text: l.note }),
    el("p", {}, el("a", { href: "/aprende-tecnicas.html", text: "Más sobre técnicas de desinformación" })));
}

/* ---------- Veredicto en lenguaje claro (v2.5) ---------- */
const VERDICT_FALLBACK = {
  refuted: { key: "bulo", word: "Bulo", sentence: "Se ha desmentido: es un **Bulo**.", advice: "No lo compartas.", scale: 0, tone: "danger" },
  misleading: { key: "enganoso", word: "Engañoso", sentence: "Tiene parte de verdad, pero exagera o le falta contexto: es **Engañoso**.", advice: "Lee el contexto completo antes de compartirlo.", scale: 1, tone: "warning" },
  outdated: { key: "enganoso", word: "Engañoso", sentence: "Fue cierto en su momento, pero ya no lo es: hoy es **Engañoso**.", advice: "Busca la información más reciente.", scale: 1, tone: "warning" },
  supported: { key: "verdadero", word: "Verdadero", sentence: "Fuentes fiables lo confirman: es **Verdadero**.", advice: "Puedes compartirlo citando la fuente.", scale: 3, tone: "success" },
  disputed: { key: "en_disputa", word: "En disputa", sentence: "Fuentes fiables dicen cosas distintas: está **En disputa**.", advice: "No lo presentes como un hecho seguro.", scale: null, tone: "warning" },
  opinion: { key: "opinion", word: "Opinión", sentence: "Es una **Opinión**, no un dato.", advice: "Valora los argumentos.", scale: null, tone: "info" },
  prediction: { key: "prediccion", word: "Predicción", sentence: "Habla del futuro: es una **Predicción**.", advice: "Consulta la fuente oficial.", scale: null, tone: "info" },
  satire: { key: "humor", word: "Humor", sentence: "Es **Humor** o sátira, no una noticia.", advice: "Si lo compartes, deja claro que es humor.", scale: null, tone: "info" },
};
const VERDICT_NONE = { key: "no_verificado", word: "No verificado", sentence: "No se han encontrado pruebas suficientes ni a favor ni en contra: **No verificado**.", advice: "No lo compartas hasta comprobarlo en una fuente fiable.", scale: 2, tone: "neutral" };
const verdictOf = (f) => f?.verdict ?? { ...(VERDICT_FALLBACK[f?.label] ?? VERDICT_NONE), provisional: !!f?.provisional };
const TONE_ICON = { danger: "bad", warning: "warn", neutral: "question", success: "ok", info: "info" };
const SCALE_STEPS = ["Bulo o falso", "Engañoso", "No verificado", "Verdadero"];

/** Inserta la frase con la palabra clave en negrita (marcada entre ** **). */
function richSentence(text) {
  const parts = String(text ?? "").split("**");
  return parts.map((p, i) => (i % 2 === 1 ? el("strong", { text: p }) : p));
}

function verdictScale(v) {
  if (v.scale === null || v.scale === undefined) return null;
  return el("ol", { class: "verdict-scale", "aria-label": `Escala de resultado: ${SCALE_STEPS[v.scale]}` },
    SCALE_STEPS.map((s, i) => el("li", { class: `step step-${i}${i === v.scale ? " is-current" : ""}`, "aria-current": i === v.scale ? "true" : null },
      el("span", { class: "step-label", text: s }))));
}

const tr = (k, fb) => window.VerificaIAi18n?.t(k, fb) ?? fb;

/** «Desmentido por Maldita.es el 3 de diciembre de 2026 · Abrir la fuente». */
function basisDate(d) {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return "";
  const dt = new Date(`${d}T12:00:00Z`);
  return Number.isNaN(dt.getTime()) ? "" : ` el ${dt.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`;
}
/**
 * Posible desajuste temporal (informe de auditoría, apartado H): la fuente es
 * bastante anterior a la fecha del contenido. No cambia el resultado; avisa de
 * que conviene comprobar que la fuente habla del mismo hecho (los bulos se
 * reciclan, pero también puede tratarse de otro suceso).
 */
function basisLine(v) {
  if (v.basis?.url) {
    const gap = temporalMismatch(v.basis.date, current?.input?.reference_date);
    return el("div", {},
      el("p", { class: "verdict-basis" }, el("strong", { text: `${v.basis.text}${basisDate(v.basis.date)}` }), " · ", extLink(v.basis.url, "Abrir la fuente")),
      gap ? el("p", { class: "verdict-basis hint temporal-gap" }, el("strong", { text: "Posible desajuste temporal: " }),
        `la fuente es ${gap >= 730 ? `unos ${Math.round(gap / 365)} años` : "más de un año"} anterior a la fecha del contenido. Comprueba que hable del mismo hecho: los bulos se reciclan, pero también puede ser otro suceso.`) : null);
  }
  const firm = ["bulo", "falso", "verdadero", "enganoso", "parcialmente_cierto", "mayoritariamente_cierto"];
  return firm.includes(v.key) && v.basis === null
    ? el("p", { class: "verdict-basis hint", text: "Sin una fuente enlazable que lo sostenga por sí sola: tómalo como provisional y revisa las fuentes de abajo." })
    : null;
}

function verdictCard(v0, n, total, extra) {
  const v = window.VerificaIAi18n?.verdict(v0) ?? v0;
  return el("div", { class: `verdict-card verdict-${v.tone}`, role: "group", "aria-label": `Resultado de la afirmación ${n} de ${total}: ${v.word}` },
    el("div", { class: "verdict-main" }, icon(TONE_ICON[v.tone] ?? "neutral"),
      el("div", {},
        el("p", { class: "verdict-kicker", text: total > 1 ? `Afirmación ${n} de ${total}` : "Resultado" }),
        el("h3", { class: "verdict-word" }, v.word, v.provisional && v.key !== "no_verificado" ? el("span", { class: "provisional", text: "provisional" }) : null, extra),
        el("p", { class: "verdict-sentence" }, ...richSentence(v.sentence)),
        basisLine(v0),
        el("p", { class: "verdict-advice" }, el("span", { "aria-hidden": "true", text: "→ " }), v.advice))),
    verdictScale(v));
}

/** Por qué, en dos o tres frases, y las fuentes clave con enlace. */
function whyBox(as) {
  const j = as.engines.joint;
  const why = (j.argument ?? []).slice(0, 2);
  const key = (as.evidence ?? []).filter((e) => e.engine === "documental" && (e.pertinence ? (e.pertinence === "demuestra" || e.pertinence === "contradice" || e.pertinence === "respaldo_provisional") : ((e.stance === "supports" || e.stance === "contradicts") && e.evidence_type !== "no_comprobada"))).slice(0, 3);
  const x3 = as.explain3;
  const similar = (as.evidence ?? []).filter((e) => e.engine === "documental" && e.correspondence === "afirmacion_similar" && (e.stance === "supports" || e.stance === "contradicts")).slice(0, 2);
  const ref = [];
  return el("div", { class: "why-box" },
    el("h4", { text: tr("why", "¿Por qué?") }),
    // 3.3: tres preguntas fijas; el argumento detallado queda en «análisis completo».
    x3 ? el("dl", { class: "explain3" },
      el("dt", { text: tr("x3.checked", "Qué se ha podido comprobar") }), el("dd", { text: x3.checked }),
      el("dt", { text: tr("x3.evidence", "Qué lo sostiene") }), el("dd", { text: x3.evidence }),
      el("dt", { text: tr("x3.unproven", "Qué sigue sin demostrarse") }), el("dd", { text: x3.unproven }),
      x3.why ? el("dt", { text: tr("x3.why", "Por qué este resultado") }) : null, x3.why ? el("dd", { text: x3.why }) : null)
      : el("ul", {}, why.map((x) => el("li", { text: x }))),
    key.length || ref.length ? el("div", {},
      el("h4", { text: tr("keysources", "Fuentes clave") }),
      el("ul", { class: "key-sources" },
        key.map((e) => el("li", {}, el("strong", { text: e.source_name }), e.pertinence === "respaldo_provisional" ? " (respaldo provisional, no es una verificación primaria)" : "", e.rating ? ` dice: «${e.rating}». ` : e.quote ? `: «${e.quote}» ` : ". ", extLink(e.url, "Abrir la fuente"))),
        ref.map((r) => el("li", {}, el("strong", { text: r.source_name }), `: «${r.quote}» `, extLink(r.url, "Abrir la fuente"))))) : null,
    as.verifier_links?.length ? el("div", {},
      similar.length ? el("p", { class: "hint" }, el("strong", { text: "Contenido parecido, no idéntico: " }),
        similar.map((e) => e.source_name).join(", "), " analiza una afirmación o un contenido distinto. Sirve de contexto, pero no demuestra lo que has pegado.") : null,
      el("h4", { text: tr("checkyourself", "Compruébalo tú") }),
      el("ul", { class: "inline-links" }, as.verifier_links.map((l) => el("li", {}, extLink(l.url, `Buscar en ${l.name}`))))) : null);
}

function renderClaim(c, as, n, total) {
  if (!as?.engines || as.error) return renderClaimLegacy(c, as, n, total);
  const f = as.final;
  const j = as.engines.joint;
  const v = verdictOf(f);
  const lang = current?.extraction?.language;
  const foreign = lang && lang.confident && lang.code !== "es";
  return el("li", { class: "claim", id: `afirmacion-${n}`, tabindex: "-1" },
    verdictCard(v, n, total, f.doubtful ? el("span", { class: "badge-doubtful", text: "fuente dudosa" }) : null),
    el("blockquote", foreign ? { lang: lang.code } : {}, c.claim_text),
    foreign && c.normalized_claim && c.normalized_claim !== c.claim_text
      ? el("p", { class: "translation" }, el("strong", { text: "En español: " }), c.normalized_claim) : null,
    el("p", { class: "easy-read", text: EASY_TEXT[f.label] ?? "" }),
    as.sensitive_domain ? el("p", { class: "meta tone-warn", text: `Tema sensible (${as.sensitive_domain}): resultado provisional; consúltalo con profesionales.` }) : null,
    whyBox(as),
    triangulationBox(as.triangulation),
    el("details", { class: "more full-analysis" },
      el("summary", { text: tr("full", "Ver el análisis completo (sentido común, fuentes y conclusión)") }),
      el("div", { class: "engines" }, panelCommonSense(as.engines.common_sense), panelDocumentary(as.engines.documentary, as), panelJoint(j, as))),
    el("details", { class: "more" }, el("summary", { text: "Tabla de trazabilidad de evidencias" }), traceTable(c, as)),
    learnBox(as.learn),
    el("details", { class: "more" },
      el("summary", { text: "Detalles técnicos" }),
      el("p", {}, el("strong", { text: "Tipo: " }), TYPE_TEXT[c.claim_type] ?? c.claim_type, ". ", el("strong", { text: "Estado técnico: " }), f.technical, "."),
      el("h4", { text: "Verificación documental por reglas" }), el("ul", {}, as.rules.reasons.map((r) => el("li", { text: r }))),
      el("h4", { text: "Verificación documental por IA" }), el("p", { text: as.llm.abstained ? "La IA no emitió un estado respaldado por evidencias." : as.llm.rationale || "Sin explicación." }),
      as.evidence.some((e) => e.kind === "statistic") ? el("div", {}, el("h4", { text: "Series estadísticas" }), ...as.evidence.filter((e) => e.kind === "statistic").map((e) => seriesTable(e))) : null,
      el("p", { class: "hint", text: f.confidence_note })),
  );
}

/* ---------- Triangulación (3.2): qué dice cada tipo de fuente ---------- */
const TRI_STATUS = { con_resultados: "consultada", sin_resultados: "sin resultados", error: "no respondió", no_consultada: "no aplica" };
function triangulationBox(t) {
  if (!t?.families) return null;
  const said = (f) => f.supports && f.contradicts ? "unas apoyan y otras contradicen"
    : f.supports ? `apoya${f.supports > 1 ? "n" : ""}` : f.contradicts ? `contradice${f.contradicts > 1 ? "n" : ""}`
    : f.status === "con_resultados" ? "no se pronuncia" : "—";
  const tone = (f) => f.supports && f.contradicts ? "warn" : f.contradicts ? "bad" : f.supports ? "ok" : "neutral";
  return el("details", { class: "more triangulation", open: t.direction === "dividida" ? "" : null },
    el("summary", { text: tr("tri.title", "Contraste entre fuentes (triangulación)") }),
    el("p", { class: `tri-summary tri-${t.direction}`, text: t.summary }),
    el("div", { class: "table-scroll", role: "region", tabindex: "0", "aria-label": "Tabla: qué dice cada tipo de fuente" },
      el("table", { class: "tri-table" },
        el("caption", { class: "visually-hidden", text: "Qué dice cada tipo de fuente consultado" }),
        el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Tipo de fuente" }), el("th", { scope: "col", text: "Búsqueda" }), el("th", { scope: "col", text: "Qué dice" }), el("th", { scope: "col", text: "Fuentes" }))),
        el("tbody", {}, t.families.map((f) => el("tr", {},
          el("th", { scope: "row", text: f.label }),
          el("td", { text: TRI_STATUS[f.status] ?? f.status }),
          el("td", { class: `tone-${tone(f)}`, text: said(f) }),
          el("td", { text: f.sources.length ? `${f.sources.join(", ")}${f.independent > 1 ? ` (${f.independent} independientes)` : ""}` : "—" })))))),
    el("p", { class: "hint", text: "Una conclusión es más sólida cuando varios tipos de fuente independientes coinciden. Si solo se pronuncia uno, o si se contradicen, el resultado es provisional." }));
}

function renderClaimLegacy(c, as, n, total) {
  if (!as && current?.pending) {
    return el("li", { class: "claim claim-pending", "aria-busy": "true" },
      el("h3", {}, el("span", { class: "spinner", "aria-hidden": "true" }), `Afirmación ${n} de ${total}: comprobando…`),
      el("blockquote", { text: c.claim_text }));
  }
  if (!as || as.error) {
    return el("li", { class: "claim" }, el("h3", { text: `Afirmación ${n} de ${total}: no se pudo comprobar` }),
      el("blockquote", { text: c.claim_text }), el("p", { class: "hint", text: as?.error ?? "Error desconocido." }));
  }
  const f = as.final;
  const tone = TONE[f.label] ?? "neutral";
  const main = as.evidence.find((e) => e.stance === "supports" || e.stance === "contradicts") ?? as.evidence[0];
  const statEv = as.evidence.filter((e) => e.kind === "statistic");
  return el("li", { class: "claim" },
    el("div", { class: `claim-head tone-${tone}` }, icon(tone),
      el("h3", {}, el("span", { class: "visually-hidden", text: `Afirmación ${n} de ${total}: ` }), f.plain,
        f.doubtful ? el("span", { class: "badge-doubtful", text: "fuente dudosa" })
          : f.provisional ? el("span", { class: "provisional", text: "provisional" }) : null)),
    f.doubtful ? el("p", { class: "meta tone-doubt", text: `Fuente dudosa: ${(f.doubtful_sources ?? []).join(", ")}. No se ha usado como prueba; contrasta con verificadores reconocidos o fuentes oficiales.` }) : null,
    el("blockquote", { text: c.claim_text }),
    el("p", { class: "easy-read", text: EASY_TEXT[f.label] ?? "" }),
    el("p", { class: "meta" }, AGREEMENT_PLAIN[f.agreement] ?? f.agreement_text, " · ", CONFIDENCE_PLAIN[f.confidence] ?? f.confidence, " ",
      el("details", { class: "info-tip" },
        el("summary", {}, el("span", { "aria-hidden": "true", text: "ⓘ" }), el("span", { class: "visually-hidden", text: "¿Qué significa?" })),
        el("p", { text: "VER-ÍA hace dos comprobaciones por separado: unas reglas fijas y una IA. Solo da un resultado firme si coinciden y hay fuentes sólidas. La seguridad indica cuánto respaldo hay; todavía es orientativa." }))),
    as.sensitive_domain ? el("p", { class: "meta tone-warn", text: `Tema sensible (${as.sensitive_domain}): resultado provisional; consúltalo con profesionales.` }) : null,
    plausibilityBox(as.plausibility),
    main ? el("p", { class: "meta hint" }, "Fuente principal: ", main.source_name, main.data ? `, ${main.data.period}` : main.published_at ? `, ${formatDate(main.published_at)}` : "") : null,
    el("details", { class: "more" },
      el("summary", { text: "Ver detalles y fuentes" }),
      el("p", {}, el("strong", { text: "Tipo: " }), TYPE_TEXT[c.claim_type] ?? c.claim_type, ". ", el("strong", { text: "Estado técnico: " }), f.technical, "."),
      statEv.length ? el("div", {}, el("h4", { text: "Comparación con estadísticas oficiales" }),
        el("ul", {}, statEv.map((e) => el("li", {}, e.stat?.explanation ?? e.fragment, " ", extLink(e.url, "Ver datos en la fuente"),
          seriesTable(e), e.data?.note ? el("p", { class: "hint", text: e.data.note }) : null)))) : null,
      el("h4", { text: "Verificación por reglas" }),
      el("ul", {}, as.rules.reasons.map((r) => el("li", { text: r }))),
      el("h4", { text: "Verificación por IA" }),
      el("p", { text: as.llm.abstained ? "La IA no emitió un estado respaldado por evidencias." : as.llm.rationale || "Sin explicación." }),
      as.evidence.length ? el("div", {}, el("h4", { text: "Evidencias" }),
        el("ul", { class: "evidence" }, as.evidence.map((e) => el("li", {},
          el("strong", { text: e.source_name }), e.kind === "scientific" && e.pub_types?.length ? ` (${studyType(e.pub_types)})` : "",
          e.reliability?.level === "dudosa" ? el("span", { class: "badge-doubtful", text: "dudosa" })
            : e.reliability?.level === "no_evaluada" ? el("span", { class: "badge-unrated", text: "no evaluada" }) : null,
          " — ", STANCE_TEXT[e.stance] ?? e.stance, ". ",
          e.reliability?.level === "dudosa" || e.reliability?.level === "no_evaluada" ? el("span", { class: "hint", text: `${e.reliability.reasons.join(" ")} ` }) : null,
          e.quote && e.kind !== "statistic" ? el("q", { text: e.quote }) : null, " ",
          e.published_at ? `(${formatDate(e.published_at)}) ` : "", extLink(e.url, e.kind === "statistic" ? "Datos" : e.kind === "scientific" ? "Ver el artículo científico" : "Artículo"))))) : null,
      as.verifier_links.length ? el("div", {}, el("h4", { text: "Buscar en verificadores" }),
        el("ul", {}, as.verifier_links.map((l) => el("li", {}, extLink(l.url, `Buscar en ${l.name}`))))) : null,
      el("h4", { text: "Qué podría cambiar esta evaluación" }),
      el("p", { text: as.what_would_change }),
      as.limitations.length ? el("div", {}, el("h4", { text: "Limitaciones" }), el("ul", {}, as.limitations.map((l) => el("li", { text: l })))) : null,
      el("p", { class: "hint", text: f.confidence_note }),
    ),
  );
}
const STUDY_TYPES = {
  "Meta-Analysis": "metaanálisis", "Systematic Review": "revisión sistemática", "Randomized Controlled Trial": "ensayo controlado aleatorizado",
  "Practice Guideline": "guía de práctica clínica", Guideline: "guía", Review: "revisión", "Retracted Publication": "RETRACTADO",
  "Observational Study": "estudio observacional", "Case Reports": "caso clínico",
};
function studyType(types) {
  const known = types.map((t) => STUDY_TYPES[t]).filter(Boolean);
  return known.length ? known.join(", ") : "artículo";
}
function formatDate(s) {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}

/* ---------- acciones ---------- */
function exportJson(a) {
  const out = {
    // Marca legible por máquinas (Reglamento (UE) 2024/1689, art. 50): contenido generado con IA.
    generado_con_ia: true,
    generador: "VER-ÍA (IA y reglas fijas), https://verificaia.nicera.workers.dev",
    valoracion_texto: (() => {
      const f = (a.assessments ?? []).filter((x) => x.final);
      if (!f.length) return null;
      const g = textAssessment(a, f.map((x) => verdictOf(x.final).key));
      return { clave: g.key, texto: g.word, motivo: g.why, criterio: "Si al menos una afirmación es bulo o falsa, el texto contiene desinformación (sin juzgar la intención)." };
    })(),
    nota_sobre_confianza: "Los campos «confidence» numéricos son valores internos que declara la IA o el sistema de reglas; no son probabilidades de veracidad ni están calibrados. El grado de confianza que se comunica es el cualitativo de «final.confidence» (alta, media o baja) y su justificación en «final.confidence_basis».",
    ...a,
  };
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
  const link = el("a", { href: URL.createObjectURL(blob), download: `verificaia-${a.created_at.slice(0, 10)}.json` });
  document.body.append(link);
  link.click();
  link.remove();
}
/** Texto en el que se busca: noticia, afirmaciones, resultados y fuentes. */
function searchableText(a) {
  const parts = [a.input?.text, a.input?.article?.title, a.input?.article?.site_name, formatDate(a.created_at)];
  for (const c of a.extraction?.claims ?? []) parts.push(c.claim_text);
  for (const as of a.assessments ?? []) {
    parts.push(as.final?.plain, as.final?.doubtful ? "fuente dudosa" : "");
    for (const e of as.evidence ?? []) parts.push(e.source_name);
  }
  return normalizeForSearch(parts.filter(Boolean).join(" "));
}
function normalizeForSearch(s) {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
async function renderHistory() {
  const list = $("history");
  let all = [];
  try { all = await listAnalyses(); } catch { /* navegador sin IndexedDB */ }
  const q = normalizeForSearch($("history-search")?.value.trim() ?? "");
  const items = q ? all.filter((a) => q.split(/\s+/).every((w) => searchableText(a).includes(w))) : all;
  $("history-count").textContent = q
    ? `${items.length} de ${all.length} análisis coinciden con la búsqueda.`
    : `${all.length} ${all.length === 1 ? "análisis guardado" : "análisis guardados"} (máximo ${HISTORY_MAX}).`;
  $("btn-clear-history").hidden = all.length === 0;
  if (!items.length) {
    list.replaceChildren(el("li", { class: "hint", text: all.length ? "Ningún análisis coincide con la búsqueda." : "Todavía no hay análisis guardados." }));
    return;
  }
  list.replaceChildren(...items.map((a) => {
    const counts = (a.assessments ?? []).map((x) => x.final?.plain).filter(Boolean);
    return el("li", { class: "history-card" },
      el("p", { class: "history-meta" }, el("time", { datetime: a.created_at, text: formatDate(a.created_at) }),
        " · ", plural(a.extraction?.claims?.length ?? 0, "afirmación", "afirmaciones"),
        (a.assessments ?? []).some((x) => x.final?.doubtful) ? el("span", { class: "badge-doubtful", text: "fuente dudosa" }) : null),
      el("p", { class: "history-text", text: `«${a.input.text.slice(0, 140)}${a.input.text.length > 140 ? "…" : ""}»` }),
      counts.length ? el("p", { class: "hint", text: [...new Set(counts)].join(" · ") }) : null,
      el("div", { class: "row-actions" },
        button("Abrir", () => { current = a; renderResults(a); }),
        el("a", { class: "btn", href: `/informe?id=${encodeURIComponent(a.id)}`, text: "Informe" }),
        button("Descargar", () => exportJson(a)),
        button("Borrar", async () => { await deleteAnalysis(a.id); renderHistory(); }, "btn-danger")));
  }));
}
function button(text, onClick, extra = "") {
  const b = el("button", { type: "button", class: `btn ${extra}`, text });
  b.addEventListener("click", onClick);
  return b;
}

/* ---------- enlaces ---------- */
let currentArticle = null;

function articleCard(art, heading = "Noticia leída") {
  const items = [
    art.site_name ? ["Medio", art.site_name] : null,
    art.author ? ["Autoría", art.author] : ["Autoría", "no indicada"],
    ["Publicada", art.published_at ? formatDate(art.published_at) : "fecha no indicada"],
    art.modified_at ? ["Actualizada", formatDate(art.modified_at)] : null,
  ].filter(Boolean);
  return el("div", {},
    el("h3", { text: heading }),
    el("p", {}, el("strong", { text: art.title ?? "(sin título)" })),
    el("ul", { class: "meta-list" }, items.map(([k, v]) => el("li", {}, `${k}: `, v))),
    el("p", {}, extLink(art.canonical_url ?? art.final_url, "Abrir la página original")),
    art.limitations?.length ? el("ul", { class: "meta-list" }, art.limitations.map((l) => el("li", { text: l }))) : null,
  );
}

async function fetchArticleIntoForm() {
  const status = $("url-status");
  const card = $("article-card");
  const url = $("url").value.trim();
  card.hidden = true;
  if (!url) { status.textContent = "Escribe la dirección de la noticia."; return; }
  status.textContent = "Leyendo la página…";
  $("btn-fetch").disabled = true;
  try {
    const art = await api("/articles/fetch", { url });
    currentArticle = art;
    card.replaceChildren(articleCard(art));
    card.hidden = false;
    $("text").value = art.text;
    updateCount();
    if (art.published_at && !$("refdate").value) $("refdate").value = art.published_at.slice(0, 10);
    status.textContent = "Texto cargado. Revísalo antes de analizar; la fecha del contenido se ha rellenado con la de publicación.";
  } catch (e) {
    currentArticle = null;
    status.textContent = e.message;
  } finally {
    $("btn-fetch").disabled = false;
  }
}

/* ---------- PDF en el navegador ---------- */
let pdfjs = null;
let currentPdf = null;
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_PDF_PAGES = 100;

function pdfDate(d) {
  // Formato PDF: D:AAAAMMDDHHmmSS
  const m = /^D:(\d{4})(\d{2})?(\d{2})?/.exec(d ?? "");
  return m ? `${m[1]}-${m[2] ?? "01"}-${m[3] ?? "01"}` : null;
}

async function readPdf(file) {
  const status = $("pdf-status");
  const card = $("pdf-card");
  card.hidden = true;
  $("btn-pdf-ocr").hidden = true;
  if (file.size > MAX_PDF_BYTES) { status.textContent = "El PDF supera 20 MB."; return; }
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (String.fromCharCode(...head) !== "%PDF-") { status.textContent = "El archivo no es un PDF válido."; return; }
  status.textContent = "Cargando el lector de PDF (solo la primera vez)…";
  try {
    pdfjs ??= await import(PDFJS_URL);
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, enableXfa: false }).promise;
    if (doc.numPages > MAX_PDF_PAGES) { status.textContent = `El PDF tiene ${doc.numPages} páginas; el máximo es ${MAX_PDF_PAGES}.`; return; }
    const meta = await doc.getMetadata().catch(() => ({ info: {} }));
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      status.textContent = `Leyendo página ${i} de ${doc.numPages}…`;
      const content = await (await doc.getPage(i)).getTextContent();
      pages.push(content.items.map((it) => it.str).join(" ").replace(/\s+/g, " ").trim());
    }
    const text = pages.map((t, i) => (t ? `[Página ${i + 1}] ${t}` : "")).filter(Boolean).join("\n\n");
    currentPdf = { doc, name: file.name, pages: doc.numPages };
    const info = meta.info ?? {};
    const created = pdfDate(info.CreationDate);
    const modified = pdfDate(info.ModDate);
    card.replaceChildren(
      el("h3", { text: "Documento leído" }),
      el("ul", { class: "meta-list" },
        el("li", {}, "Archivo: ", file.name),
        el("li", {}, "Título en los metadatos: ", info.Title || "no indicado"),
        el("li", {}, "Autoría en los metadatos: ", info.Author || "no indicada"),
        el("li", {}, "Páginas: ", String(doc.numPages)),
        el("li", {}, "Creado: ", created ?? "no indicado", modified && modified !== created ? ` · Modificado: ${modified}` : "")),
      el("p", { class: "hint", text: "Los metadatos de un PDF se pueden editar fácilmente: son un indicio, no una prueba de autoría ni de fecha." }),
    );
    card.hidden = false;
    $("text").value = text.slice(0, MAX_CHARS);
    updateCount();
    if (created && !$("refdate").value) $("refdate").value = created;
    // Escaneado: menos de 50 caracteres de texto por página de media.
    const scanned = text.replace(/\[Página \d+\]/g, "").trim().length / doc.numPages < 50;
    $("btn-pdf-ocr").hidden = !scanned;
    status.textContent = scanned
      ? "El PDF apenas tiene texto: parece escaneado. Puedes leer sus primeras páginas con OCR."
      : `Texto cargado${text.length > MAX_CHARS ? " (recortado a 20.000 caracteres)" : ""}. Revísalo antes de analizar; cada fragmento indica su página.`;
  } catch {
    status.textContent = "No se pudo leer el PDF en este dispositivo. Puede estar protegido o dañado.";
  }
}

async function ocrPdfPages() {
  if (!currentPdf) return;
  const status = $("pdf-status");
  const max = Math.min(currentPdf.pages, 5);
  try {
    const worker = await ocrWorker(status);
    const parts = [];
    for (let i = 1; i <= max; i++) {
      status.textContent = `OCR de la página ${i} de ${max}…`;
      const page = await currentPdf.doc.getPage(i);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      const { data } = await worker.recognize(canvas);
      parts.push(`[Página ${i}] ${data.text.trim()}`);
    }
    await worker.terminate();
    $("text").value = parts.join("\n\n").slice(0, MAX_CHARS);
    updateCount();
    status.textContent = `Se han leído ${max} páginas con OCR. Revisa el texto: el reconocimiento puede tener errores.`;
  } catch {
    status.textContent = "No se pudo hacer el OCR en este dispositivo.";
  }
}

/* ---------- Turnstile (anti-bots) ---------- */
let config = {};
let turnstileToken = null;
let turnstileWidget = null;
let turnstileFailed = false;
function setupTurnstile(siteKey) {
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  script.async = true;
  script.onload = () => {
    turnstileWidget = window.turnstile.render("#turnstile", {
      sitekey: siteKey,
      language: "es",
      appearance: "interaction-only",
      callback: (t) => { turnstileToken = t; turnstileFailed = false; },
      "expired-callback": () => { turnstileToken = null; },
      "error-callback": () => { turnstileToken = null; turnstileFailed = true; },
    });
  };
  script.onerror = () => { turnstileFailed = true; turnstileWidget = -1; };
  document.head.append(script);
}

/* ---------- evolución del dato ---------- */
function seriesTable(e) {
  const d = e.data;
  if (!d?.history?.length) return null;
  const fmtV = (v) => (d.unit === "percent" ? `${v.toLocaleString("es-ES", { maximumFractionDigits: 1 })} %` : v.toLocaleString("es-ES"));
  const targetLabel = d.history[d.history.length - 1]?.period;
  const isBase = (h) => d.base_period !== null && (h.period === d.base_period || (d.base_value === h.value && h.period !== targetLabel && d.history.indexOf(h) === 0));
  const rowLabel = (h) => (h.period === targetLabel ? `${h.period} (comparado)` : isBase(h) ? `${h.period} (punto de partida)` : h.period);
  return el("table", { class: "series" },
    el("caption", { text: `${d.indicator} (${d.geo})` }),
    el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Periodo" }), el("th", { scope: "col", text: "Dato oficial" }))),
    el("tbody", {}, d.history.map((h) => el("tr", { class: h.period === targetLabel || isBase(h) ? "target" : null },
      el("th", { scope: "row", text: rowLabel(h) }),
      el("td", { text: fmtV(h.value) })))),
  );
}

/* ---------- OCR en el navegador ---------- */
// Bibliotecas alojadas en la propia web (public/vendor): sin terceros que vean tu IP.
// pdf.js 4.10.38 y Tesseract.js 5.1.1 (Apache-2.0); idioma: español (4.0.0_best_int).
const VENDOR = `${location.origin}/vendor`;
const TESSERACT_URL = `${VENDOR}/tesseract/tesseract.esm.min.js`;
const PDFJS_URL = `${VENDOR}/pdfjs/pdf.min.mjs`;
const PDFJS_WORKER_URL = `${VENDOR}/pdfjs/pdf.worker.min.mjs`;
let tesseract = null;
async function ocrWorker(status) {
  tesseract ??= await import(TESSERACT_URL);
  const T = tesseract.default ?? tesseract;
  return T.createWorker("spa", 1, {
    workerPath: `${VENDOR}/tesseract/worker.min.js`,
    corePath: `${VENDOR}/tesseract-core`,
    langPath: `${VENDOR}/tessdata`,
    gzip: true,
    logger: (m) => { if (m.status === "recognizing text") status.textContent = `Leyendo: ${Math.round(m.progress * 100)} %`; },
  });
}
async function runOcr(file) {
  const status = $("ocr-status");
  if (file.size > 10 * 1024 * 1024) { status.textContent = "La imagen supera 10 MB."; return; }
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { status.textContent = "Formato no admitido. Usa PNG, JPG o WEBP."; return; }
  status.textContent = "Cargando el lector de texto (solo la primera vez)…";
  try {
    const worker = await ocrWorker(status);
    const { data } = await worker.recognize(file);
    await worker.terminate();
    $("text").value = data.text.trim().slice(0, MAX_CHARS);
    updateCount();
    // 3.4: la cifra del lector de texto no está calibrada; se da un nivel cualitativo.
    const ocr = data.confidence >= 85 ? "alta" : data.confidence >= 60 ? "media" : "baja";
    status.textContent = `Texto reconocido (calidad de lectura ${ocr}, según el propio lector; no es una medida calibrada). Revísalo y corrígelo antes de analizar.`;
    $("text").focus();
  } catch {
    status.textContent = "No se pudo leer la imagen en este dispositivo. Copia el texto a mano.";
  }
}


/* ---------- procedencia y manipulación de imágenes (en el dispositivo) ---------- */
const FINDING = {
  ai: ["warn", "Indicio de IA"], edit: ["warn", "Indicio de edición"], info: ["neutral", "Información"], privacy: ["warn", "Privacidad"],
};
const ELA_MAX_SIDE = 1600;

async function decodeImage(blob, opts = {}) {
  return createImageBitmap(blob, { imageOrientation: "none", ...opts });
}
function toCanvas(bmp, w = bmp.width, h = bmp.height) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d", { willReadFrequently: true }).drawImage(bmp, 0, 0, w, h);
  return c;
}

/**
 * Análisis del nivel de error (ELA): se vuelve a guardar la imagen como JPEG y
 * se amplifican las diferencias. Las zonas pegadas o retocadas a veces destacan,
 * pero los bordes, textos y zonas lisas también lo hacen: solo es un indicio.
 */
async function errorLevelCanvas(file) {
  const bmp = await decodeImage(file);
  const k = Math.min(1, ELA_MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const orig = toCanvas(bmp, w, h);
  bmp.close?.();
  const blob = await new Promise((r) => orig.toBlob(r, "image/jpeg", 0.9));
  const re = await decodeImage(blob);
  const again = toCanvas(re, w, h);
  re.close?.();
  const a = orig.getContext("2d").getImageData(0, 0, w, h);
  const b = again.getContext("2d").getImageData(0, 0, w, h);
  const out = new ImageData(w, h);
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.min(255, (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2])) * 6);
    out.data[i] = d; out.data[i + 1] = d; out.data[i + 2] = d; out.data[i + 3] = 255;
  }
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").putImageData(out, 0, 0);
  return c;
}

/** Compara la miniatura interna (EXIF) con la imagen: si no coinciden, pudo editarse o recortarse. */
async function thumbnailCheck(file, thumbBytes) {
  try {
    const t = await decodeImage(new Blob([thumbBytes], { type: "image/jpeg" }));
    const m = await decodeImage(file);
    const ra = t.width / t.height, rb = m.width / m.height;
    if (Math.abs(ra - rb) / rb > 0.04) {
      return { level: "edit", title: "La miniatura interna tiene otra proporción", detail: "La pequeña vista previa que guarda el archivo no tiene la misma forma que la imagen: es habitual cuando se recorta una foto después de hacerla." };
    }
    const a = toCanvas(t).getContext("2d").getImageData(0, 0, t.width, t.height).data;
    const b = toCanvas(m, t.width, t.height).getContext("2d").getImageData(0, 0, t.width, t.height).data;
    t.close?.(); m.close?.();
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) sum += Math.abs((a[i] + a[i + 1] + a[i + 2]) - (b[i] + b[i + 1] + b[i + 2])) / 3;
    const mean = sum / (a.length / 4);
    if (mean > 28) {
      return { level: "edit", title: "La miniatura interna no coincide con la imagen", detail: "La vista previa que guarda el archivo muestra algo distinto de la imagen actual. Puede indicar que se editó después de hacer la foto (o que un programa no actualizó la miniatura)." };
    }
    return { level: "info", title: "La miniatura interna coincide con la imagen", detail: "No se ven cambios entre la vista previa guardada en el archivo y la imagen." };
  } catch {
    return null;
  }
}

async function runForensics(file) {
  const box = $("img-forensics");
  const body = $("forensics-body");
  box.hidden = false;
  body.replaceChildren(el("p", { class: "hint", text: "Analizando la procedencia de la imagen…" }));
  if (file.size > 10 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/.test(file.type)) {
    body.replaceChildren(el("p", { class: "hint", text: "Solo se pueden analizar imágenes PNG, JPG o WEBP de hasta 10 MB." }));
    return;
  }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const r = await analyzeImageBytes(bytes);
    const findings = [...r.findings];
    if (r.thumbnail) {
      const t = await thumbnailCheck(file, r.thumbnail);
      if (t) findings.push(t);
    }
    const order = { ai: 0, edit: 1, privacy: 2, info: 3 };
    findings.sort((x, y) => order[x.level] - order[y.level]);
    const anyAi = findings.some((f) => f.level === "ai");
    const anyEdit = findings.some((f) => f.level === "edit");
    const verdict = anyAi
      ? "Hay indicios de que la imagen se creó o modificó con inteligencia artificial."
      : anyEdit ? "Hay indicios de edición. No significa necesariamente que esté manipulada."
      : "No hemos encontrado indicios de IA ni de edición en los metadatos. Eso no garantiza que sea auténtica.";
    const rows = [
      ["Formato", `${r.format.toUpperCase()}${r.width && r.height ? `, ${r.width} × ${r.height} píxeles` : ""}`],
      r.exif?.make || r.exif?.model ? ["Cámara o móvil", [r.exif.make, r.exif.model].filter(Boolean).join(" ")] : null,
      r.exif?.datetimeOriginal ? ["Fecha de la foto", r.exif.datetimeOriginal] : null,
      r.exif?.software ? ["Programa", r.exif.software] : null,
      r.xmp?.creatorTool ? ["Creada con", r.xmp.creatorTool] : null,
      r.xmp?.historyAgents?.length ? ["Historial de edición", r.xmp.historyAgents.join(" → ")] : null,
      ["Credenciales de contenido (C2PA)", r.c2pa ? "Sí (comprueba la firma en el verificador oficial)" : "No"],
      ["Ubicación GPS", r.exif?.hasGps ? "Sí (no se muestra)" : "No"],
    ].filter(Boolean);

    const ela = r.format === "jpeg"
      ? el("details", { class: "more" },
          el("summary", { text: "Ver el análisis del nivel de error (ELA, experimental)" }),
          el("p", { class: "hint", text: "Se vuelve a guardar la imagen y se resaltan las diferencias. Si una zona brilla mucho más que otras parecidas, pudo pegarse o retocarse. Pero los bordes, los textos y los detalles finos también brillan, y una imagen guardada muchas veces se ve uniforme: úsalo solo como pista, nunca como prueba. Es una función experimental: no interviene en el resultado de VER-ÍA." }),
          el("div", { id: "ela-slot" }, el("p", { class: "hint", text: "Abre este apartado para calcularlo." })))
      : el("p", { class: "hint", text: "El análisis del nivel de error (ELA) solo es útil con fotos JPG." });

    body.replaceChildren(
      el("p", { class: "headline", text: verdict }),
      el("ul", { class: "findings" }, findings.map((f) => {
        const [tone, label] = FINDING[f.level];
        return el("li", { class: `finding tone-${tone}` }, icon(tone),
          el("div", {}, el("p", {}, el("strong", { text: `${label}: ${f.title}` })), el("p", { text: f.detail })));
      })),
      el("table", { class: "meta-table" }, el("caption", { text: "Metadatos encontrados" }),
        el("tbody", {}, rows.map(([k, v]) => el("tr", {}, el("th", { scope: "row", text: k }), el("td", { text: v }))))),
      ela,
      el("details", { class: "more" },
        el("summary", { text: "Qué más mirar para detectar una imagen falsa" }),
        el("ul", {},
          el("li", { text: "Busca la imagen en Google Lens o TinEye: la versión más antigua suele ser la original y muestra su contexto real (fecha, lugar, autoría)." }),
          el("li", { text: "Compara lo que dice el mensaje con lo que muestra la foto: clima, estación, carteles, matrículas, idioma de los letreros." }),
          el("li", { text: "En imágenes de IA, revisa manos y dedos, textos deformados, reflejos y sombras incoherentes, fondos que se funden, objetos que se repiten." }),
          el("li", { text: "Consulta si un verificador ya la analizó en Google Fact Check Explorer." }),
          el("li", { text: "Si tiene credenciales de contenido (C2PA), ábrela en el verificador oficial: muestra quién la creó y qué cambios tuvo." }),
          el("li", { text: "Desconfía si solo circula en mensajería o redes, sin un medio o institución que la firme." }))),
    );
    const det = body.querySelector("details.more");
    if (r.format === "jpeg" && det) {
      det.addEventListener("toggle", async () => {
        const slot = $("ela-slot");
        if (!det.open || slot.dataset.done) return;
        slot.dataset.done = "1";
        slot.replaceChildren(el("p", { class: "hint", text: "Calculando…" }));
        try {
          const c = await errorLevelCanvas(file);
          c.className = "ela-canvas";
          c.setAttribute("role", "img");
          c.setAttribute("aria-label", "Mapa del nivel de error de la imagen: las zonas más claras cambiaron más al volver a guardarla. Es una ayuda visual, no una prueba.");
          slot.replaceChildren(el("figure", {}, c, el("figcaption", { class: "hint", text: "Zonas claras: cambiaron más al volver a guardar la imagen." })));
        } catch {
          slot.replaceChildren(el("p", { class: "hint", text: "Este navegador no permite calcular el análisis del nivel de error." }));
        }
      });
    }
  } catch {
    body.replaceChildren(el("p", { class: "hint", text: "No se pudieron leer los metadatos de esta imagen." }));
  }
}

/* ---------- arranque ---------- */
const EXAMPLES = {
  stat: "La tasa de paro juvenil en España fue del 28,7 % en 2023, la más alta de la Unión Europea.",
  hoax: "Las vacunas contra la COVID-19 contienen chips 5G para controlar a la población.",
  opinion: "El nuevo horario de los colegios es un desastre y nadie debería aceptarlo.",
  // Bulos y timos que circulan cada Navidad (ejemplos para probar; el resultado lo da el análisis).
  loteria: "Jugar todos los años el mismo número de la Lotería de Navidad aumenta las probabilidades de que te toque el Gordo.",
  paquete: "Correos está enviando SMS para que pagues 1,99 € de aduanas y así poder recibir tu paquete de Navidad.",
  frio: "Salir a la calle con el pelo mojado en invierno provoca resfriados.",
};
function updateCount() {
  $("text-count").textContent = `${$("text").value.length.toLocaleString("es-ES")} de 20.000 caracteres`;
}
function init() {
  $("form").addEventListener("submit", runAnalysis);
  // Modo aula: casilla o enlace con ?aula=1 (para compartirlo con el alumnado o en la pizarra digital).
  const aulaBox = $("aula-toggle");
  aula.on = new URLSearchParams(location.search).get("aula") === "1";
  aulaBox.checked = aula.on;
  aulaBox.addEventListener("change", () => { aula.on = aulaBox.checked; aula.ready = false; });
  $("aula-go").addEventListener("click", () => {
    $("aula-predict").hidden = true;
    aula.ready = true;
    $("form").requestSubmit();
  });
  $("aula-back").addEventListener("click", () => {
    $("aula-predict").hidden = true;
    showForm(true);
    $("text").focus();
  });
  $("btn-cancel").addEventListener("click", () => analysisAbort?.abort());
  $("text").addEventListener("input", updateCount);
  for (const r of document.querySelectorAll('input[name="input-type"]')) {
    r.addEventListener("change", () => {
      if (!r.checked) return;
      $("image-block").hidden = r.value !== "image";
      $("url-block").hidden = r.value !== "url";
      $("pdf-block").hidden = r.value !== "pdf";
      if (r.value !== "url") currentArticle = null;
    });
  }
  $("btn-fetch").addEventListener("click", fetchArticleIntoForm);
  for (const b of document.querySelectorAll("[data-example]")) {
    b.addEventListener("click", () => {
      const radio = document.querySelector('input[name="input-type"][value="text"]');
      radio.checked = true;
      radio.dispatchEvent(new Event("change"));
      $("text").value = EXAMPLES[b.dataset.example];
      $("country").value = "ES";
      updateCount();
      $("text").focus();
    });
  }
  // Un solo campo para empezar: si se pega solo un enlace en el cuadro de texto, se pasa a «Enlace».
  $("text").addEventListener("paste", () => setTimeout(() => {
    const v = $("text").value.trim();
    if (!/^https?:\/\/\S+$/.test(v) || v.length > 2048) return;
    const radio = document.querySelector('input[name="input-type"][value="url"]');
    radio.checked = true;
    radio.dispatchEvent(new Event("change"));
    $("url").value = v;
    $("text").value = "";
    updateCount();
    $("url").focus();
    $("url-detected").hidden = false;
  }, 0));
  $("btn-new").addEventListener("click", () => {
    try { window.speechSynthesis?.cancel(); } catch { /* sin voz */ }
    // 3.1: un análisis nuevo empieza con el formulario vacío (texto, enlace, archivos y fecha).
    clearInputs();
    currentArticle = null;
    $("delete-status").replaceChildren();
    showForm(true);
    $("results").hidden = true;
    $("aula-reflect").hidden = true;
    $("analizar").scrollIntoView({ block: "start" });
    $("text").focus();
  });
  $("pdf").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) readPdf(f); });
  $("btn-pdf-ocr").addEventListener("click", ocrPdfPages);
  $("image").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) { runForensics(f); runOcr(f); } });
  $("btn-export").addEventListener("click", () => current && exportJson(current));
  $("btn-share").addEventListener("click", shareResult);
  $("share-instagram").addEventListener("click", shareInstagram);
  $("share-image").addEventListener("click", downloadCard);
  $("share-copy").addEventListener("click", copyShareLink);
  for (const id of ["share-whatsapp", "share-x", "share-telegram", "share-facebook"]) {
    $(id).addEventListener("click", (e) => { if ($(id).getAttribute("aria-disabled") === "true") e.preventDefault(); });
  }
  $("easy-toggle").checked = localStorage.getItem("verificaia.easy") === "1";
  document.body.classList.toggle("easy", $("easy-toggle").checked);
  $("easy-toggle").addEventListener("change", (e) => {
    document.body.classList.toggle("easy", e.target.checked);
    try { localStorage.setItem("verificaia.easy", e.target.checked ? "1" : "0"); } catch { /* sin almacenamiento */ }
  });
  receiveSharedContent();
  document.addEventListener("verificaia:lang", () => { if (current && !$("results").hidden) renderResults(current, { focus: false }); });
  $("btn-print").addEventListener("click", () => window.print());
  $("btn-delete").addEventListener("click", async () => {
    if (!current) return;
    const removed = current;
    const fields = { text: $("text").value, url: $("url").value, refdate: $("refdate").value };
    await deleteAnalysis(removed.id);
    try { window.speechSynthesis?.cancel(); } catch { /* sin voz */ }
    current = null;
    // Se borra este análisis y todo lo que lo enlaza (el enlace analizado, el enlace para
    // compartir y la noticia), pero no el resto del historial ni tus preferencias.
    clearInputs();
    history.replaceState(null, "", location.pathname + (aula.on ? "?aula=1" : ""));
    $("results").hidden = true;
    $("aula-reflect").hidden = true;
    showForm(true);
    renderHistory();
    const undo = el("button", { class: "btn btn-small", type: "button", text: "Deshacer" });
    undo.addEventListener("click", async () => {
      await saveAnalysis(removed);
      $("text").value = fields.text;
      $("url").value = fields.url;
      $("refdate").value = fields.refdate;
      $("text").dispatchEvent(new Event("input"));
      current = removed;
      renderResults(removed);
      renderHistory();
      $("delete-status").replaceChildren();
    });
    $("delete-status").replaceChildren(el("span", { text: "Análisis borrado de tu historial. El formulario está vacío para que añadas un texto o un enlace nuevo. " }), undo);
    $("text").focus();
  });
  $("btn-clear-history").addEventListener("click", async () => {
    if (!window.confirm("¿Borrar todo tu historial de este navegador? No se puede deshacer.")) return;
    await clearAnalyses();
    renderHistory();
  });
  $("history-search").addEventListener("input", () => renderHistory());
  $("btn-report").addEventListener("click", () => $("report-dialog").showModal());
  $("report-copy").addEventListener("click", async () => {
    const report = {
      motivo: $("report-text").value,
      versiones: current?.extraction?.versions,
      resultados: current?.assessments?.map((x) => ({ afirmacion: x.claim_id, estado: x.final?.technical, reglas: x.rules?.rule })),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      $("report-status").textContent = "Aviso copiado al portapapeles.";
    } catch {
      $("report-status").textContent = "No se pudo copiar automáticamente; selecciona y copia el texto.";
    }
  });
  // Al imprimir se abren todos los detalles para que salgan en el PDF.
  window.addEventListener("beforeprint", () => document.querySelectorAll("details.more, details.panel-more").forEach((d) => (d.open = true)));
  // La opción de clave propia se retiró en la 2.8: se borra cualquier clave guardada antes.
  try { localStorage.removeItem("verificaia.key"); } catch { /* almacenamiento no disponible */ }
  fetch(`${API}/config`).then((r) => r.json()).then((c) => {
    config = c;
    $("demo-banner").hidden = c.mode !== "demo";
    if (c.turnstile_site_key) setupTurnstile(c.turnstile_site_key);
    const fb = safeUrl(c.feedback_url);
    if (fb && fb.startsWith("https://")) {
      for (const id of ["beta-feedback", "feedback-link"]) $(id).href = fb;
      $("beta-feedback").hidden = false;
      feedbackReady = true;
      if (current && !$("results").hidden) $("feedback-box").hidden = false;
    }
    if (c.report_url) {
      $("report-link").replaceChildren("Después, pégalo aquí: ", extLink(c.report_url, "formulario de informes de error"));
      $("report-link").hidden = false;
    }
  }).catch(() => {});
  updateCount();
  renderHistory();
}
init();


/* ---------- compartir el resultado (v2.7: WhatsApp, X, Telegram, Facebook, Instagram) ---------- */
const AUTHOR = "Nicolás Cendrero Ramos";
const BRAND_LINE = `VER-ÍA · herramienta creada por ${AUTHOR}`;
let sharePrepared = null; // { id, url, text, summary }

/** Prepara el enlace y el texto (sin red: todo va en el fragmento #d=…). */
async function prepareShare() {
  if (!current || current.pending) return null;
  if (sharePrepared?.id === current.id) return sharePrepared;
  const summary = summarize(current);
  const code = await encodeSummary(summary);
  const url = `${location.origin}/resultado.html#d=${code}`;
  const text = `${headlineFromSummary(summary)} (Resultado automático con IA.) Compruébalo con las fuentes en VER-ÍA (de ${AUTHOR}):`;
  sharePrepared = { id: current.id, url, text, summary };
  return sharePrepared;
}

/** Pone los enlaces de cada red cuando el resultado está listo (antes del clic, para que no los bloquee el navegador). */
async function updateShareLinks() {
  const links = {
    "share-whatsapp": (p) => `https://wa.me/?text=${encodeURIComponent(`${p.text} ${p.url}`)}`,
    "share-x": (p) => `https://x.com/intent/post?text=${encodeURIComponent(p.text)}&url=${encodeURIComponent(p.url)}`,
    "share-telegram": (p) => `https://t.me/share/url?url=${encodeURIComponent(p.url)}&text=${encodeURIComponent(p.text)}`,
    "share-facebook": (p) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(p.url)}`,
  };
  const p = await prepareShare().catch(() => null);
  for (const [id, make] of Object.entries(links)) {
    const a = $(id);
    if (!a) continue;
    if (p) { a.href = make(p); a.removeAttribute("aria-disabled"); } else { a.href = "#"; a.setAttribute("aria-disabled", "true"); }
  }
  for (const id of ["btn-share", "share-instagram", "share-image", "share-copy"]) if ($(id)) $(id).disabled = !p;
}

async function shareResult() {
  const status = $("share-status");
  status.textContent = "Preparando…";
  try {
    const p = await prepareShare();
    if (!p) return;
    const card = await drawCard(p.summary, "landscape");
    const file = card ? new File([card], "verificaia-resultado.png", { type: "image/png" }) : null;
    if (navigator.share) {
      const data = { title: "Resultado de VER-ÍA", text: p.text, url: p.url };
      if (file && navigator.canShare?.({ files: [file] })) data.files = [file];
      await navigator.share(data);
      status.textContent = "Compartido.";
      return;
    }
    await navigator.clipboard.writeText(`${p.text} ${p.url}`);
    status.replaceChildren("Enlace copiado al portapapeles. ", file ? downloadLink(file) : "");
  } catch (e) {
    if (e?.name === "AbortError") { status.textContent = ""; return; }
    status.textContent = "No se pudo compartir automáticamente. Usa los botones de cada red o «Copiar enlace».";
  }
}

/** Instagram no permite compartir enlaces desde la web: se prepara una imagen vertical (1080×1350). */
async function shareInstagram() {
  const status = $("share-status");
  const p = await prepareShare();
  if (!p) return;
  const card = await drawCard(p.summary, "portrait");
  if (!card) { status.textContent = "Tu navegador no ha podido crear la imagen."; return; }
  const file = new File([card], "verificaia-instagram.png", { type: "image/png" });
  try {
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "Resultado de VER-ÍA", text: `${p.text} ${p.url}` });
      status.textContent = "Elige Instagram en el menú para publicarla en tu perfil o en una historia.";
      return;
    }
  } catch (e) {
    if (e?.name === "AbortError") { status.textContent = ""; return; }
  }
  await navigator.clipboard?.writeText(`${p.text} ${p.url}`).catch(() => {});
  status.replaceChildren("Imagen lista para Instagram: descárgala y súbela desde la app. El enlace se ha copiado para que lo pegues en el texto o en una historia. ", downloadLink(file));
}

async function downloadCard() {
  const p = await prepareShare();
  if (!p) return;
  const card = await drawCard(p.summary, "landscape");
  if (!card) return;
  $("share-status").replaceChildren("Imagen lista. ", downloadLink(new File([card], "verificaia-resultado.png", { type: "image/png" })));
}

async function copyShareLink() {
  const p = await prepareShare();
  if (!p) return;
  try {
    await navigator.clipboard.writeText(`${p.text} ${p.url}`);
    $("share-status").textContent = "Enlace copiado al portapapeles.";
  } catch {
    $("share-status").replaceChildren("Copia este enlace: ", el("a", { href: p.url, text: "enlace del resultado" }));
  }
}

function downloadLink(file) {
  return el("a", { href: URL.createObjectURL(file), download: file.name, text: `Descargar la imagen (${file.name})` });
}
const SUMMARY_FALLBACK_WORD = { refuted: "Bulo", misleading: "Engañoso", outdated: "Engañoso", supported: "Verdadero", disputed: "En disputa", opinion: "Opinión", prediction: "Predicción", satire: "Humor", unverifiable: "No verificable" };
const wordOf = (c) => c.w ?? SUMMARY_FALLBACK_WORD[c.l] ?? "No verificado";
function headlineFromSummary(s) {
  const words = s.c.map(wordOf);
  const uniq = [...new Set(words)];
  if (s.c.length === 1) return `VER-ÍA: «${words[0]}».`;
  const g = globalAssessment(words.map(keyOfWord));
  return `VER-ÍA: «${g.word}» (${uniq.map((w) => `${words.filter((x) => x === w).length} «${w}»`).join(", ")}).`;
}

/** Colores de la tarjeta por palabra del veredicto (contraste ≥ 4,5:1 con texto blanco). */
const CARD_COLOR = { Bulo: "#b42318", Falso: "#b42318", Engañoso: "#8a5300", "Parcialmente cierto": "#8a5300", "Mayoritariamente cierto": "#8a5300", "En disputa": "#8a5300", Verdadero: "#1a7f37", "No verificado": "#4b5563", "No verificable": "#4b5563", Opinión: "#0f5f73", Predicción: "#0f5f73", Humor: "#0f5f73" };

/** Carga una imagen del propio sitio (para dibujarla en la tarjeta); null si falla. */
function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Tarjeta-imagen: «landscape» 1200×630 (WhatsApp, X, Facebook) o «portrait» 1080×1350 (Instagram). */
async function drawCard(s, format = "landscape") {
  try {
    const portrait = format === "portrait";
    const W = portrait ? 1080 : 1200, H = portrait ? 1350 : 630, M = portrait ? 80 : 60;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext("2d");
    if (!g) return null;
    g.fillStyle = "#102640"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#0b1c30"; g.fillRect(0, 0, W, portrait ? 190 : 130);
    // Marca: logotipo VER-ÍA (versión para fondo oscuro, con el texto en contornos).
    const logo = await loadImage("/icons/veria-logo-oscuro.svg");
    const lh = portrait ? 96 : 76;
    if (logo) g.drawImage(logo, M, ((portrait ? 190 : 130) - lh) / 2, lh * (228 / 64), lh);
    else { g.fillStyle = "#ffffff"; g.font = `700 ${portrait ? 60 : 48}px system-ui, sans-serif`; g.fillText("VER-ÍA", M, portrait ? 115 : 83); }
    g.fillStyle = "#ffffff";
    let y = portrait ? 300 : 200;
    g.font = `700 ${portrait ? 46 : 36}px system-ui, sans-serif`;
    y = wrap(g, s.c.length === 1 ? "Resultado de la comprobación" : `Valoración del texto: ${globalAssessment(s.c.map((c) => keyOfWord(wordOf(c)))).word} (${s.c.length} afirmaciones)`, M, y, W - 2 * M, 50, 2);
    const max = portrait ? 4 : 2;
    for (const c of s.c.slice(0, max)) {
      const word = wordOf(c);
      y += portrait ? 100 : 56;
      g.font = `800 ${portrait ? 44 : 34}px system-ui, sans-serif`;
      const pw = g.measureText(word).width + 40, ph = portrait ? 66 : 52;
      g.fillStyle = CARD_COLOR[word] ?? "#4b5563";
      roundRect(g, M, y - ph + 14, pw, ph, 14); g.fill();
      g.fillStyle = "#ffffff"; g.fillText(word, M + 20, y);
      g.font = `400 ${portrait ? 38 : 28}px system-ui, sans-serif`; g.fillStyle = "#e8eef5";
      y = wrap(g, `«${c.t}»`, M, y + (portrait ? 62 : 44), W - 2 * M, portrait ? 48 : 36, portrait ? 3 : 2);
    }
    if (s.c.length > max) { y += 40; g.font = "400 28px system-ui, sans-serif"; g.fillText(`y ${s.c.length - max} más en el enlace`, M, y); }
    // Pie con el nombre de la herramienta y del autor.
    g.fillStyle = "#0b1c30"; g.fillRect(0, H - (portrait ? 170 : 110), W, portrait ? 170 : 110);
    g.fillStyle = "#ffffff";
    fitFont(g, BRAND_LINE, W - 2 * M, portrait ? 34 : 26, 700);
    g.fillText(BRAND_LINE, M, H - (portrait ? 105 : 64));
    g.fillStyle = "#cfe9e3"; g.font = `400 ${portrait ? 30 : 22}px system-ui, sans-serif`;
    g.fillText(`Resultado automático con IA · comprueba las fuentes en ${location.host}`, M, H - (portrait ? 55 : 28));
    return await new Promise((r) => canvas.toBlob(r, "image/png"));
  } catch {
    return null;
  }
}
/** Reduce el tamaño de letra hasta que el texto quepa en una línea. */
function fitFont(g, text, maxW, size, weight) {
  let s = size;
  do { g.font = `${weight} ${s}px system-ui, sans-serif`; s -= 1; } while (g.measureText(text).width > maxW && s > 14);
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function wrap(g, text, x, y, maxW, lineH, maxLines) {
  const words = text.split(/\s+/);
  let line = "";
  let lines = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (g.measureText(test).width > maxW && line) {
      lines++;
      if (lines === maxLines) { g.fillText(`${line}…`, x, y); return y; }
      g.fillText(line, x, y);
      y += lineH;
      line = words[i];
    } else line = test;
  }
  if (line) g.fillText(line, x, y);
  return y;
}

/* ---------- recibir contenido compartido desde otras apps (Web Share Target) ---------- */
function receiveSharedContent() {
  const params = new URLSearchParams(location.search);
  const parts = ["title", "text", "url"].map((k) => (params.get(k) ?? "").trim()).filter(Boolean);
  if (!parts.length) return;
  history.replaceState(null, "", location.pathname);
  const joined = [...new Set(parts)].join("\n").slice(0, MAX_CHARS);
  const onlyUrl = /^https?:\/\/\S+$/.test(joined);
  const mode = onlyUrl ? "url" : "text";
  const radio = document.querySelector(`input[name="input-type"][value="${mode}"]`);
  radio.checked = true;
  radio.dispatchEvent(new Event("change"));
  if (onlyUrl) {
    $("url").value = joined;
    $("url-status").textContent = "Enlace recibido. Pulsa «Leer la noticia».";
    $("url").focus();
  } else {
    $("text").value = joined;
    updateCount();
    $("text").focus();
  }
}
