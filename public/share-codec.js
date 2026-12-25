// Codifica un resumen del resultado en el fragmento de la URL (#d=…).
// El fragmento nunca se envía al servidor: compartir no guarda nada en VER-ÍA.
const LABELS = ["supported", "refuted", "misleading", "unproven", "disputed", "outdated", "satire", "opinion", "prediction", "unverifiable", "insufficient"];
const MAX_CLAIMS = 8;
const MAX_TEXT = 220;
const MAX_SOURCES = 3;
const TRI_DIRECTIONS = ["apoya", "contradice", "dividida", "ninguna"];
/** Palabras del veredicto que se pueden compartir (v2.7). */
export const VERDICT_WORDS = ["Bulo", "Falso", "Engañoso", "Parcialmente cierto", "Mayoritariamente cierto", "No verificado", "No verificable", "Verdadero", "En disputa", "Opinión", "Predicción", "Humor"];

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(str) {
  const s = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}
const safeHttp = (u) => {
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
};

/** Resumen mínimo y público de un análisis. */
export function summarize(analysis) {
  const byId = new Map((analysis.assessments ?? []).map((x) => [x.claim_id, x]));
  return {
    v: 1,
    d: analysis.created_at,
    c: (analysis.extraction?.claims ?? []).slice(0, MAX_CLAIMS).map((c) => {
      const a = byId.get(c.id);
      const sources = (a?.evidence ?? [])
        .filter((e) => (e.stance === "supports" || e.stance === "contradicts" || e.kind === "statistic") && e.reliability?.level !== "dudosa" && e.reliability?.level !== "no_evaluada")
        .slice(0, MAX_SOURCES)
        .map((e) => ({ n: String(e.source_name).slice(0, 80), u: safeHttp(e.url) }))
        .filter((s) => s.u);
      const w = a?.final?.verdict?.word;
      const tri = a?.triangulation;
      return { t: String(c.claim_text).slice(0, MAX_TEXT), l: a?.final?.label ?? "insufficient", f: a?.final?.doubtful ? "d" : a?.final?.provisional ? "p" : "", s: sources, ...(VERDICT_WORDS.includes(w) ? { w } : {}),
        // 3.3: triangulación resumida (sentido y número de tipos de fuente que coinciden).
        ...(tri && TRI_DIRECTIONS.includes(tri.direction) ? { g: tri.direction, k: Math.min(5, (tri.agreeing ?? []).length) } : {}) };
    }),
  };
}

export async function encodeSummary(summary) {
  const raw = new TextEncoder().encode(JSON.stringify(summary));
  if (typeof CompressionStream === "function") return "z" + b64url(await pipe(raw, new CompressionStream("deflate-raw")));
  return "j" + b64url(raw);
}

/** Decodifica y VALIDA: cualquier dato inesperado se descarta. */
export async function decodeSummary(code) {
  if (!code || code.length > 12000) return null;
  try {
    const bytes = unb64url(code.slice(1));
    const json = code[0] === "z" ? await pipe(bytes, new DecompressionStream("deflate-raw")) : code[0] === "j" ? bytes : null;
    if (!json) return null;
    const data = JSON.parse(new TextDecoder().decode(json));
    if (data?.v !== 1 || !Array.isArray(data.c)) return null;
    return {
      d: typeof data.d === "string" && !Number.isNaN(Date.parse(data.d)) ? data.d : null,
      c: data.c.slice(0, MAX_CLAIMS).map((c) => ({
        t: String(c?.t ?? "").slice(0, MAX_TEXT),
        l: LABELS.includes(c?.l) ? c.l : "insufficient",
        f: c?.f === "d" || c?.f === "p" ? c.f : "",
        w: VERDICT_WORDS.includes(c?.w) ? c.w : null,
        g: TRI_DIRECTIONS.includes(c?.g) ? c.g : null,
        k: Number.isInteger(c?.k) && c.k >= 0 && c.k <= 5 ? c.k : 0,
        s: (Array.isArray(c?.s) ? c.s : []).slice(0, MAX_SOURCES)
          .map((s) => ({ n: String(s?.n ?? "").slice(0, 80), u: safeHttp(String(s?.u ?? "")) }))
          .filter((s) => s.u && s.n),
      })).filter((c) => c.t),
    };
  } catch {
    return null;
  }
}
