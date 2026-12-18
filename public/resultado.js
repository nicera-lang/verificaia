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
const MARK = { ok: "✓", bad: "✗", warn: "!", neutral: "–" };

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
  box.replaceChildren(el("ol", { class: "claims" }, data.c.map((c, i) => {
    const [tone, plain] = PLAIN[c.l];
    return el("li", { class: "claim" },
      el("div", { class: `claim-head tone-${tone}` },
        el("span", { class: "shared-mark", "aria-hidden": "true", text: MARK[tone] }),
        el("h2", { class: "shared-h" }, el("span", { class: "visually-hidden", text: `Afirmación ${i + 1}: ` }), plain,
          c.f === "d" ? el("span", { class: "badge-doubtful", text: "fuente dudosa" }) : c.f === "p" ? el("span", { class: "provisional", text: "provisional" }) : null)),
      el("blockquote", { text: c.t }),
      c.s.length
        ? el("p", { class: "meta" }, "Fuentes: ", ...c.s.flatMap((s, j) => [j ? " · " : "", el("a", { href: s.u, target: "_blank", rel: "noopener noreferrer" }, s.n, el("span", { class: "visually-hidden", text: " (se abre en otra pestaña)" }))]))
        : el("p", { class: "hint", text: "Sin fuentes que se pronuncien." }));
  })));
}
main();
