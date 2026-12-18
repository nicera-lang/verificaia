// VerificaIA – interfaz. Sin dependencias; todo el texto se inserta con textContent.
import { encodeSummary, summarize } from "./share-codec.js";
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
  }[kind];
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
async function api(path, body) {
  const headers = { "content-type": "application/json" };
  const key = $("userkey").value.trim();
  if (key) headers["x-mistral-key"] = key;
  const res = await fetch(`${API}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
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
  if ($("remember-key").checked && $("userkey").value.trim()) localStorage.setItem("verificaia.key", $("userkey").value.trim());
  if (!$("remember-key").checked) localStorage.removeItem("verificaia.key");

  const country = $("country").value;
  const reference_date = $("refdate").value || undefined;
  $("submit").disabled = true;
  $("results").hidden = true;
  $("progress").hidden = false;
  setSteps(["Extrayendo afirmaciones", "Buscando verificaciones previas y estadísticas oficiales", "Comparando fuentes (reglas e IA)", "Preparando el informe"]);
  try {
    markStep(0, "active");
    const ex = await api("/claims/extract", { text, country, reference_date, personal_data_ack: true, turnstile_token: turnstileToken ?? undefined });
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
    await runPool(claims, ASSESS_CONCURRENCY, async (claim) => {
      let result;
      try {
        result = await api("/claims/assess", { claim, country, reference_date });
      } catch (e) {
        result = { claim_id: claim.id, error: e.message };
      }
      current.assessments.push(result);
      done++;
      $("progress-live").textContent = `Comprobada ${done} de ${claims.length}`;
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
    $("progress-live").textContent = "Análisis terminado.";
    renderHistory();
  } catch (e) {
    errorBox.textContent = `No se pudo completar el análisis. ${e.message}`;
    errorBox.hidden = false;
    $("progress").hidden = true;
  } finally {
    $("submit").disabled = false;
  }
}

/* ---------- resultados ---------- */
function showForm(show) {
  $("form").hidden = !show;
  $("analizar").classList.toggle("collapsed", !show);
}
function renderResults(a, { focus = true } = {}) {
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
  const summaryParts = [
    el("p", { class: "headline", text: headline(a, tally, prior) }),
    el("p", { class: "summary-title" }, el("strong", { text: a.pending
      ? `Comprobando ${plural(n, "afirmación", "afirmaciones")}: ${doneCount} de ${n} terminadas…`
      : `${plural(n, "afirmación analizada", "afirmaciones analizadas")}.` })),
    el("ul", { class: "tally" }, Object.entries(tally).filter(([, v]) => v > 0).map(([k, v]) =>
      el("li", { class: `tally-item tone-${k}` }, icon(k === "doubt" ? "warn" : k), el("span", { class: "tally-n", text: String(v) }), " ", TONE_LABEL[k][v === 1 ? 0 : 1]))),
  ];
  if (lim.length) summaryParts.push(el("p", { class: "hint" }, el("strong", { text: "Limitaciones: " }), lim.join(" ")));
  summaryParts.push(readingGuide());
  $("summary").replaceChildren(...summaryParts);
  $("summary").setAttribute("aria-busy", a.pending ? "true" : "false");
  $("btn-share").disabled = !!a.pending;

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
function readingGuide() {
  return el("details", { class: "guide" },
    el("summary", { text: "Cómo leer este resultado" }),
    el("p", { text: "Cada afirmación del texto recibe uno de estos resultados. VerificaIA es una ayuda: revisa siempre las fuentes antes de compartir." }),
    el("ul", { class: "guide-list" }, Object.entries(PLAIN_BY_LABEL).map(([label, plain]) =>
      el("li", {}, icon(TONE[label] ?? "neutral"), el("strong", { text: `${plain}: ` }), EASY_TEXT[label]))),
    el("p", { class: "hint" }, "«Fuente dudosa»: la única fuente que se pronuncia no es fiable y no se ha usado como prueba. «Provisional»: tema sensible o pruebas incompletas; consúltalo con profesionales."));
}

function renderClaim(c, as, n, total) {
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
        el("p", { text: "VerificaIA hace dos comprobaciones por separado: unas reglas fijas y una IA. Solo da un resultado firme si coinciden y hay fuentes sólidas. La seguridad indica cuánto respaldo hay; todavía es orientativa." }))),
    as.sensitive_domain ? el("p", { class: "meta tone-warn", text: `Tema sensible (${as.sensitive_domain}): resultado provisional; consúltalo con profesionales.` }) : null,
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
          e.reliability?.level === "dudosa" ? el("span", { class: "badge-doubtful", text: "dudosa" }) : null,
          " — ", STANCE_TEXT[e.stance] ?? e.stance, ". ",
          e.reliability?.level === "dudosa" ? el("span", { class: "hint", text: `${e.reliability.reasons.join(" ")} ` }) : null,
          e.quote && e.kind !== "statistic" ? el("q", { text: e.quote }) : null, " ",
          e.published_at ? `(${formatDate(e.published_at)}) ` : "", extLink(e.url, e.kind === "statistic" ? "Datos" : e.kind === "scientific" ? "Ver en PubMed" : "Artículo"))))) : null,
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
  const blob = new Blob([JSON.stringify(a, null, 2)], { type: "application/json" });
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
    status.textContent = `Texto reconocido (confianza del lector: ${Math.round(data.confidence)} de 100). Revísalo y corrígelo antes de analizar.`;
    $("text").focus();
  } catch {
    status.textContent = "No se pudo leer la imagen en este dispositivo. Copia el texto a mano.";
  }
}

/* ---------- arranque ---------- */
const EXAMPLES = {
  stat: "La tasa de paro juvenil en España fue del 28,7 % en 2023, la más alta de la Unión Europea.",
  hoax: "Las vacunas contra la COVID-19 contienen chips 5G para controlar a la población.",
  opinion: "El nuevo horario de los colegios es un desastre y nadie debería aceptarlo.",
};
function updateCount() {
  $("text-count").textContent = `${$("text").value.length.toLocaleString("es-ES")} de 20.000 caracteres`;
}
function init() {
  $("form").addEventListener("submit", runAnalysis);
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
  $("btn-new").addEventListener("click", () => {
    showForm(true);
    $("results").hidden = true;
    $("analizar").scrollIntoView({ block: "start" });
    $("text").focus();
  });
  $("pdf").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) readPdf(f); });
  $("btn-pdf-ocr").addEventListener("click", ocrPdfPages);
  $("image").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) runOcr(f); });
  $("btn-export").addEventListener("click", () => current && exportJson(current));
  $("btn-share").addEventListener("click", shareResult);
  $("easy-toggle").checked = localStorage.getItem("verificaia.easy") === "1";
  document.body.classList.toggle("easy", $("easy-toggle").checked);
  $("easy-toggle").addEventListener("change", (e) => {
    document.body.classList.toggle("easy", e.target.checked);
    try { localStorage.setItem("verificaia.easy", e.target.checked ? "1" : "0"); } catch { /* sin almacenamiento */ }
  });
  receiveSharedContent();
  $("btn-print").addEventListener("click", () => window.print());
  $("btn-delete").addEventListener("click", async () => {
    if (!current) return;
    await deleteAnalysis(current.id);
    current = null;
    $("results").hidden = true;
    showForm(true);
    renderHistory();
    $("h-analizar").focus?.();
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
      $("report-status").textContent = "Informe copiado al portapapeles.";
    } catch {
      $("report-status").textContent = "No se pudo copiar automáticamente; selecciona y copia el texto.";
    }
  });
  // Al imprimir se abren todos los detalles para que salgan en el PDF.
  window.addEventListener("beforeprint", () => document.querySelectorAll("details.more").forEach((d) => (d.open = true)));
  const savedKey = localStorage.getItem("verificaia.key");
  if (savedKey) { $("userkey").value = savedKey; $("remember-key").checked = true; }
  fetch(`${API}/config`).then((r) => r.json()).then((c) => {
    config = c;
    $("demo-banner").hidden = c.mode !== "demo";
    if (c.turnstile_site_key) setupTurnstile(c.turnstile_site_key);
    if (c.report_url) {
      $("report-link").replaceChildren("Después, pégalo aquí: ", extLink(c.report_url, "formulario de informes de error"));
      $("report-link").hidden = false;
    }
  }).catch(() => {});
  updateCount();
  renderHistory();
}
init();


/* ---------- compartir el resultado ---------- */
async function shareResult() {
  if (!current || current.pending) return;
  const status = $("share-status");
  status.textContent = "Preparando…";
  try {
    const summary = summarize(current);
    const code = await encodeSummary(summary);
    const url = `${location.origin}/resultado.html#d=${code}`;
    const title = "Resultado de VerificaIA";
    const text = `${headlineFromSummary(summary)} Fuentes y detalles:`;
    const card = await drawCard(summary);
    const file = card ? new File([card], "verificaia-resultado.png", { type: "image/png" }) : null;
    if (navigator.share) {
      const data = { title, text, url };
      if (file && navigator.canShare?.({ files: [file] })) data.files = [file];
      await navigator.share(data);
      status.textContent = "Compartido.";
      return;
    }
    await navigator.clipboard.writeText(`${text} ${url}`);
    status.replaceChildren("Enlace copiado al portapapeles. ", file ? downloadLink(file) : "");
  } catch (e) {
    if (e?.name === "AbortError") { status.textContent = ""; return; }
    status.textContent = "No se pudo compartir automáticamente. Usa «Imprimir o guardar PDF».";
  }
}
function downloadLink(file) {
  const a = el("a", { href: URL.createObjectURL(file), download: file.name, text: "Descargar la tarjeta (imagen)" });
  return a;
}
function headlineFromSummary(s) {
  const bad = s.c.filter((c) => TONE[c.l] === "bad").length;
  const ok = s.c.filter((c) => TONE[c.l] === "ok").length;
  if (bad) return `VerificaIA: ${bad} de ${s.c.length} afirmaciones son falsas según las fuentes.`;
  if (ok === s.c.length && ok) return "VerificaIA: las fuentes confirman lo comprobado.";
  return "VerificaIA: no hay pruebas suficientes para confirmarlo ni desmentirlo.";
}

/** Tarjeta-imagen 1200×630 para compartir en mensajería. */
async function drawCard(s) {
  try {
    const W = 1200, H = 630;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext("2d");
    if (!g) return null;
    g.fillStyle = "#0f5f73"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#ffffff"; g.font = "700 44px system-ui, sans-serif"; g.fillText("VerificaIA", 60, 90);
    g.font = "700 40px system-ui, sans-serif";
    let y = wrap(g, headlineFromSummary(s).replace(/^VerificaIA: /, ""), 60, 170, W - 120, 50, 2);
    const colors = { ok: "#9be7b0", bad: "#ffb4a8", warn: "#ffd98a", neutral: "#d7eef5" };
    g.font = "400 30px system-ui, sans-serif";
    for (const c of s.c.slice(0, 3)) {
      y += 30;
      g.fillStyle = colors[TONE[c.l] ?? "neutral"];
      g.font = "700 28px system-ui, sans-serif";
      g.fillText(PLAIN_BY_LABEL[c.l] ?? "", 60, y);
      g.fillStyle = "#ffffff"; g.font = "400 28px system-ui, sans-serif";
      y = wrap(g, `«${c.t}»`, 60, y + 38, W - 120, 36, 2);
    }
    g.fillStyle = "#d7eef5"; g.font = "400 24px system-ui, sans-serif";
    g.fillText(`Comprueba las fuentes en ${location.host}`, 60, H - 40);
    return await new Promise((r) => canvas.toBlob(r, "image/png"));
  } catch {
    return null;
  }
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
