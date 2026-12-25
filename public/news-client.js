// VER-ÍA – consulta de prensa (GDELT) desde el navegador de cada persona.
//
// GDELT limita a una consulta cada 5 segundos por dirección IP. Los servidores
// de Cloudflare comparten dirección con muchas otras aplicaciones, así que desde
// el servidor el límite salta casi siempre. GDELT admite consultas desde
// cualquier web (CORS «*»), de modo que el navegador consulta con su propia
// dirección y pasa los titulares al análisis. Solo se envían palabras clave.
// Si falla, el servidor lo intenta como antes.

const BASE = "https://api.gdeltproject.org/api/v2/doc/doc";
/** Tipos de afirmación para los que el análisis busca prensa (igual que el servidor). */
export const NEWS_TYPES = new Set(["factual", "causal", "attributed_quote"]);

// Mismas palabras vacías y misma lógica que src/connectors/gdelt.ts (hay una prueba que lo comprueba).
const STOP = new Set(("el la los las un una unos unas de del al a en y o u que se su sus por para con sin sobre entre como más menos muy ya no si ha han " +
  "fue era es son está están ser estar hay este esta estos estas ese esa eso esos esas lo le les nos mi tu yo él ella ellos ellas " +
  "pero porque cuando donde desde hasta según ante tras durante también tan todo toda todos todas otro otra otros otras cada mismo " +
  "hace hecho dice dicen tras años año día días vez veces ahora hoy ayer mañana nuevo nueva nuevos nuevas gran grandes primer primera").split(" "));

export function newsKeywords(text, max = 4) {
  const words = String(text).replace(/[«»"“”'’()[\]{}¿?¡!.,;:]/g, " ").split(/\s+/).filter(Boolean);
  const proper = [];
  const common = [];
  words.forEach((w, i) => {
    const low = w.toLowerCase();
    if (STOP.has(low) || w.length < 4 || /^\d+([.,]\d+)?%?$/.test(w)) return;
    if (/^\p{Lu}/u.test(w) && i > 0) { if (!proper.includes(w)) proper.push(w); }
    else if (!common.includes(low)) common.push(low);
  });
  common.sort((a, b) => b.length - a.length);
  return [...proper, ...common].slice(0, max);
}

/** Pistas de prensa en el formato que acepta la API de VER-ÍA (campo «news_hint»). */
export function toHints(json) {
  const arts = Array.isArray(json?.articles) ? json.articles : [];
  return arts
    .filter((a) => typeof a?.url === "string" && /^https:\/\//.test(a.url) && a.url.length <= 500 && typeof a.title === "string")
    .slice(0, 25)
    .map((a) => ({
      url: a.url,
      title: String(a.title).slice(0, 300),
      domain: String(a.domain ?? "").slice(0, 100),
      seendate: String(a.seendate ?? "").slice(0, 20),
      sourcecountry: String(a.sourcecountry ?? "").slice(0, 40),
    }));
}

// Una consulta cada 5,5 s como mínimo, aunque se analicen varias afirmaciones a la vez.
let nextSlot = 0;
async function waitTurn(signal) {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + 5_500;
  if (wait) await new Promise((resolve, reject) => {
    const t = setTimeout(resolve, wait);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("Cancelado", "AbortError")); }, { once: true });
  });
}

/**
 * Devuelve los titulares para una afirmación, o null si no aplica o falla
 * (en ese caso el servidor hace su propio intento).
 */
/** Dominios de verificadores profesionales que se buscan aparte (3.2, triangulación). */
export const FACTCHECK_DOMAINS = ["maldita.es", "newtral.es", "verifica.efe.com", "verificat.cat", "factual.afp.com", "fullfact.org", "poligrafo.iol.pt", "chequeado.com"];

async function gdeltQuery(query, signal, fetchImpl) {
  const p = new URLSearchParams({ query, mode: "artlist", format: "json", maxrecords: "25", sort: "hybridrel", timespan: "12m" });
  await waitTurn(signal);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  signal?.addEventListener("abort", () => ctrl.abort(), { once: true });
  try {
    const res = await fetchImpl(`${BASE}?${p}`, { signal: ctrl.signal, credentials: "omit", referrerPolicy: "no-referrer" });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text.trim().startsWith("{")) return null; // GDELT responde con texto cuando limita
    return toHints(JSON.parse(text));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Devuelve los titulares para una afirmación, o null si no aplica o falla
 * (en ese caso el servidor hace su propio intento). Hace dos búsquedas
 * (triangulación, 3.2): una en la prensa general y otra solo en verificadores
 * profesionales, para encontrar desmentidos recientes que la base de Google
 * Fact Check todavía no recoge. Primero van los titulares de verificadores.
 */
export async function newsHintsFor(claim, { signal, fetchImpl = globalThis.fetch } = {}) {
  if (!NEWS_TYPES.has(claim?.claim_type)) return null;
  const kw = newsKeywords(claim.claim_text ?? "");
  if (kw.length < 2) return null;
  const query = kw.map((k) => (/\s/.test(k) ? `"${k}"` : k)).join(" ");
  try {
    const general = await gdeltQuery(query, signal, fetchImpl);
    if (general === null) return null;
    let checks = [];
    try {
      checks = (await gdeltQuery(`${query} (${FACTCHECK_DOMAINS.map((d) => `domain:${d}`).join(" OR ")})`, signal, fetchImpl)) ?? [];
    } catch (e) {
      if (signal?.aborted) throw e;
    }
    const seen = new Set();
    return [...checks, ...general].filter((h) => (seen.has(h.url) ? false : (seen.add(h.url), true))).slice(0, 25);
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}
