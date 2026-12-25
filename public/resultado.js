import { globalAssessment, keyOfWord } from "./global-verdict.js";
// Muestra un resultado compartido a partir del fragmento #d=… (sin pedir nada al servidor).
import { decodeSummary } from "./share-codec.js";

const PLAIN = {
  supported: ["ok", "Las fuentes lo confirman"], refuted: ["bad", "Las fuentes lo contradicen"],
  misleading: ["warn", "Tiene parte de verdad, pero engaña"], unproven: ["neutral", "No hemos encontrado pruebas"],
  disputed: ["warn", "Las fuentes fiables no se ponen de acuerdo"], outdated: ["warn", "Fue cierto, pero ya no"],
  satire: ["neutral", "Es humor, no una noticia"], opinion: ["neutral", "Es una opinión, no un dato"],
  prediction: ["neutral", "Habla del futuro; no se puede comprobar aún"], unverifiable: ["neutral", "No se puede comprobar con datos"],
  insufficient: ["neutral", "No tenemos datos suficientes para decir nada"],
};
const WORD_OF_LABEL = { supported: "Verdadero", refuted: "Falso", misleading: "Engañoso", disputed: "En disputa", outdated: "Engañoso", satire: "Humor", opinion: "Opinión", prediction: "Predicción", unverifiable: "No verificable" };
/** Triangulación resumida (3.3). */
const TRI_TEXT = (g, k) => g === "dividida" ? "Contraste entre fuentes: no coinciden (resultado provisional)."
  : g === "ninguna" ? "Contraste entre fuentes: ninguna se pronuncia con claridad."
  : k >= 2 ? `Contraste entre fuentes: coinciden ${k} tipos de fuente independientes.`
  : "Contraste entre fuentes: solo se pronuncia un tipo de fuente.";
const MARK = { ok: "✓", bad: "✗", warn: "!", neutral: "–" };
/** Palabra del veredicto (v2.7) → tono. */
const WORD_TONE = { Bulo: "bad", Falso: "bad", Engañoso: "warn", "Parcialmente cierto": "warn", "Mayoritariamente cierto": "warn", "En disputa": "warn", Verdadero: "ok" };

function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v; else if (k === "text") n.textContent = v; else n.setAttribute(k, String(v));
  }
  for (const c of children.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}

async function main() {
  const box = document.getElementById("shared");
  const code = new URLSearchParams(location.hash.slice(1)).get("d");
  const data = await decodeSummary(code);
  if (!data || !data.c.length) {
    box.replaceChildren(el("p", { class: "notice notice-error", text: "El enlace no es válido o está incompleto. Pide que te lo vuelvan a enviar." }));
    return;
  }
  if (data.d) {
    document.getElementById("shared-date").textContent =
      `Análisis del ${new Date(data.d).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}.`;
  }
  const g = data.c.length > 1 ? globalAssessment(data.c.map((c) => keyOfWord(c.w ?? WORD_OF_LABEL[c.l]))) : null;
  box.replaceChildren(g ? el("div", { class: `verdict-summary global global-${g.tone}` },
    el("p", { class: "headline" }, "Valoración del texto: ", el("strong", { class: `vs-${g.tone}`, text: g.word })),
    el("p", { text: g.why }),
    el("p", { class: "hint" }, "El texto tiene varias afirmaciones comprobadas por separado. Si al menos una es un bulo o un dato falso, el texto contiene desinformación. ", el("a", { href: "/aprende.html#desinformacion", text: "Qué significa" }))) : "",
  el("ol", { class: "claims" }, data.c.map((c, i) => {
    const [labelTone, plain] = PLAIN[c.l];
    const tone = c.w ? WORD_TONE[c.w] ?? "neutral" : labelTone;
    return el("li", { class: "claim" },
      el("div", { class: `claim-head tone-${tone}` },
        el("span", { class: "shared-mark", "aria-hidden": "true", text: MARK[tone] }),
        el("h2", { class: "shared-h" }, el("span", { class: "visually-hidden", text: `Afirmación ${i + 1}: ` }), c.w ? el("strong", { text: c.w }) : plain, c.w ? el("span", { class: "shared-sub", text: ` · ${plain}` }) : null,
          c.f === "d" ? el("span", { class: "badge-doubtful", text: "fuente dudosa" }) : c.f === "p" ? el("span", { class: "provisional", text: "provisional" }) : null)),
      el("blockquote", { text: c.t }),
      c.s.length
        ? el("p", { class: "meta" }, "Fuentes: ", ...c.s.flatMap((s, j) => [j ? " · " : "", el("a", { href: s.u, target: "_blank", rel: "noopener noreferrer" }, s.n, el("span", { class: "visually-hidden", text: " (se abre en otra pestaña)" }))]))
        : el("p", { class: "hint", text: "Sin fuentes que se pronuncien." }),
      c.g ? el("p", { class: "meta", text: TRI_TEXT(c.g, c.k) }) : null);
  })));
}
main();
