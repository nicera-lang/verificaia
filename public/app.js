// VerificaIA – interfaz. Sin dependencias; todo el texto se inserta con textContent.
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
const saveAnalysis = (a) => store("readwrite", (s) => s.put(a));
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

async function runAnalysis(evt) {
  evt.preventDefault();
  const errorBox = $("form-error");
  errorBox.hidden = true;
  const text = $("text").value.trim();
  const problems = [];
  if (text.length < 20) problems.push("Escribe o pega un texto de al menos 20 caracteres.");
  if (text.length > MAX_CHARS) problems.push("El texto supera 20.000 caracteres.");
  if (!$("ack").checked) problems.push("Marca la casilla del aviso sobre datos personales.");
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
    if (turnstileWidget !== null) { window.turnstile?.reset(turnstileWidget); turnstileToken = null; }
    markStep(0, "done");
    const assessments = [];
    markStep(1, "active");
    const factual = ex.claims;
    for (let i = 0; i < factual.length; i++) {
      $("progress-live").textContent = `Comprobando afirmación ${i + 1} de ${factual.length}`;
      try {
        assessments.push(await api("/claims/assess", { claim: factual[i], country, reference_date }));
      } catch (e) {
        assessments.push({ claim_id: factual[i].id, error: e.message });
      }
      if (i === 0) markStep(2, "active");
    }
    markStep(1, "done");
    markStep(2, "done");
    markStep(3, "active");
    current = {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      input: {
        text, country, reference_date: reference_date ?? null,
        article: currentArticle && document.querySelector('input[name="input-type"]:checked')?.value === "url"
          ? { ...currentArticle, text: undefined } : null,
      },
      extraction: ex,
      assessments,
    };
    await saveAnalysis(current).catch(() => {});
    markStep(3, "done");
    renderResults(current);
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
function renderResults(a) {
  $("progress").hidden = true;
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

  // Resumen
  const lim = [...(a.extraction.limitations ?? [])];
  const counts = {};
  for (const as of a.assessments) if (as.final) counts[as.final.plain] = (counts[as.final.plain] ?? 0) + 1;
  const summaryParts = [
    el("p", {}, el("strong", { text: `${a.extraction.claims.length} afirmaciones analizadas.` }), " ",
      Object.entries(counts).map(([k, v]) => `${k}: ${v}.`).join(" ")),
  ];
  if (lim.length) summaryParts.push(el("p", {}, el("strong", { text: "Limitaciones: " }), lim.join(" ")));
  $("summary").replaceChildren(...summaryParts);

  // Tarjetas
  const byId = new Map(a.assessments.map((x) => [x.claim_id, x]));
  $("claims").replaceChildren(...a.extraction.claims.map((c, i) => renderClaim(c, byId.get(c.id), i + 1, a.extraction.claims.length)));
  const v = a.extraction.versions ?? {};
  $("versions").textContent = `pipeline ${v.pipeline}, reglas ${v.policy}, IA ${v.llm}, modo ${v.mode}`;
  results.focus();
}

function renderClaim(c, as, n, total) {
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
        f.provisional ? el("span", { class: "provisional", text: "provisional" }) : null)),
    el("blockquote", { text: c.claim_text }),
    el("p", { class: "meta" }, f.agreement_text, " · confianza ", f.confidence),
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
          el("strong", { text: e.source_name }), e.kind === "scientific" && e.pub_types?.length ? ` (${studyType(e.pub_types)})` : "", " — ", STANCE_TEXT[e.stance] ?? e.stance, ". ",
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
async function renderHistory() {
  const list = $("history");
  let items = [];
  try { items = await listAnalyses(); } catch { /* navegador sin IndexedDB */ }
  if (!items.length) {
    list.replaceChildren(el("li", { class: "hint", text: "Todavía no hay análisis guardados." }));
    return;
  }
  list.replaceChildren(...items.map((a) => el("li", {},
    `${formatDate(a.created_at)} · «${a.input.text.slice(0, 80)}${a.input.text.length > 80 ? "…" : ""}»`,
    el("span", { class: "row-actions" },
      button("Abrir", () => { current = a; renderResults(a); }),
      button("Exportar", () => exportJson(a)),
      button("Borrar", async () => { await deleteAnalysis(a.id); renderHistory(); }, "btn-danger")))));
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
function setupTurnstile(siteKey) {
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  script.async = true;
  script.onload = () => {
    turnstileWidget = window.turnstile.render("#turnstile", {
      sitekey: siteKey,
      language: "es",
      callback: (t) => { turnstileToken = t; },
      "expired-callback": () => { turnstileToken = null; },
    });
  };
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
const TESSERACT_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js";
const PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
let tesseract = null;
async function ocrWorker(status) {
  tesseract ??= await import(TESSERACT_URL);
  const T = tesseract.default ?? tesseract;
  return T.createWorker("spa", 1, {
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
  $("pdf").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) readPdf(f); });
  $("btn-pdf-ocr").addEventListener("click", ocrPdfPages);
  $("image").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) runOcr(f); });
  $("btn-export").addEventListener("click", () => current && exportJson(current));
  $("btn-print").addEventListener("click", () => window.print());
  $("btn-delete").addEventListener("click", async () => {
    if (!current) return;
    await deleteAnalysis(current.id);
    current = null;
    $("results").hidden = true;
    renderHistory();
    $("h-analizar").focus?.();
  });
  $("btn-clear-history").addEventListener("click", async () => { await clearAnalyses(); renderHistory(); });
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
