/**
 * Cobertura de prensa: GDELT DOC 2.0 API (gratuita, sin clave). Indexa noticias
 * de todo el mundo en más de 65 idiomas. Solo devuelve titular, dominio, fecha
 * de indexación, idioma y país: VER-ÍA no descarga los artículos.
 *
 * Sirve para saber si un hecho nuevo lo cuentan medios y cuántos de forma
 * independiente. Un titular nunca es una prueba directa: es evidencia
 * indirecta de que algo se ha publicado. GDELT pide no hacer más de una
 * consulta cada pocos segundos; si limita o falla, se registra y se sigue.
 */
import type { Evidence } from "../core/schemas";
import { sanitizeText } from "../core/sanitize";
import { isKnownFactcheckerUrl } from "../core/reliability";
import { ConnectorError, fetchWithTimeout, type FetchLike } from "./common";

const BASE = "https://api.gdeltproject.org/api/v2/doc/doc";

interface GdeltArticle {
  url?: string;
  title?: string;
  seendate?: string;
  domain?: string;
  language?: string;
  sourcecountry?: string;
}

const STOP = new Set(("el la los las un una unos unas de del al a en y o u que se su sus por para con sin sobre entre como más menos muy ya no si ha han " +
  "fue era es son está están ser estar hay este esta estos estas ese esa eso esos esas lo le les nos mi tu yo él ella ellos ellas " +
  "pero porque cuando donde desde hasta según ante tras durante también tan todo toda todos todas otro otra otros otras cada mismo " +
  "hace hecho dice dicen tras años año día días vez veces ahora hoy ayer mañana nuevo nueva nuevos nuevas gran grandes primer primera").split(" "));

/** Palabras clave para buscar noticias: nombres propios primero, luego las palabras más informativas. */
export function newsKeywords(text: string, max = 4): string[] {
  const words = text.replace(/[«»"“”'’()[\]{}¿?¡!.,;:]/g, " ").split(/\s+/).filter(Boolean);
  const proper: string[] = [];
  const common: string[] = [];
  words.forEach((w, i) => {
    const low = w.toLowerCase();
    if (STOP.has(low) || w.length < 4 || /^\d+([.,]\d+)?%?$/.test(w)) return;
    if (/^\p{Lu}/u.test(w) && i > 0) { if (!proper.includes(w)) proper.push(w); }
    else if (!common.includes(low)) common.push(low);
  });
  common.sort((a, b) => b.length - a.length);
  return [...proper, ...common].slice(0, max);
}

/** «20260708T124500Z» → «2026-07-08». */
export function gdeltDate(s: string | undefined): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})T/.exec(s ?? "");
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Marca de las conclusiones que solo se deducen del titular de un verificador (3.2). */
export const HEADLINE_MARK = "según el titular";

/** Conclusión que expresa el titular de una verificación, o null si no la expresa. */
export function headlineRating(title: string): string | null {
  const t = title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/^(si|es cierto|es verdad|verdadero)[,:\s]/.test(t)) return `Verdadero (${HEADLINE_MARK})`;
  if (/^(no|falso|bulo)[,:\s]|es falso|es un bulo|no es real|manipulad[oa]|generad[oa] con (ia|inteligencia artificial)|es (un )?montaje|es ia\b|nada prueba|no hay (pruebas|constancia|registros)|no ha (dado|dicho|anunciado|publicado|comprado|amenazado)|no son |no es /.test(t)) return `Falso (${HEADLINE_MARK})`;
  return null;
}

/**
 * Un titular de un verificador profesional es una verificación, no una noticia más
 * (triangulación, 3.2): así se encuentran desmentidos recientes que la base de
 * Google Fact Check todavía no recoge. La conclusión se deduce del titular y el
 * resultado que se apoye solo en titulares es siempre provisional.
 */
export function asVerifierHeadline(e: Evidence): Evidence {
  if (e.kind !== "news" || !isKnownFactcheckerUrl(e.url)) return e;
  const rating = headlineRating(e.title);
  const site = e.source_name.replace(/\s*\(.*\)$/, "");
  return {
    ...e, kind: "factcheck", source_name: site, rating,
    fragment: rating ? `Titular de la verificación: "${e.title}". Conclusión: ${rating}` : `Titular de la verificación: "${e.title}".`,
  };
}

export function parseGdelt(json: unknown, max = 5): Evidence[] {
  const arts = ((json ?? {}) as { articles?: GdeltArticle[] }).articles ?? [];
  const now = new Date().toISOString();
  const out: Evidence[] = [];
  const seenDomains = new Set<string>();
  for (const a of arts) {
    const url = String(a.url ?? "");
    if (!/^https?:\/\//.test(url)) continue;
    const title = sanitizeText(a.title ?? "").slice(0, 300);
    if (title.length < 15) continue;
    const domain = sanitizeText(a.domain ?? "").toLowerCase().slice(0, 100);
    // Un artículo por medio: varios del mismo medio no son fuentes independientes.
    if (!domain || seenDomains.has(domain)) continue;
    seenDomains.add(domain);
    const id = `news_${out.length + 1}_${domain.replace(/[^a-z0-9]/g, "").slice(0, 20)}`;
    out.push({
      id,
      kind: "news",
      source_name: `${domain}${a.sourcecountry ? ` (${sanitizeText(a.sourcecountry).slice(0, 40)})` : ""}`,
      url,
      title,
      published_at: gdeltDate(a.seendate),
      retrieved_at: now,
      fragment: title,
      rating: null,
      data: null,
    });
    if (out.length >= max) break;
  }
  return out;
}

/** Titulares de GDELT con los de verificadores convertidos y colocados primero. */
export function triangulateNews(news: Evidence[]): Evidence[] {
  const conv = news.map(asVerifierHeadline);
  return [...conv.filter((e) => e.kind === "factcheck"), ...conv.filter((e) => e.kind !== "factcheck")];
}

export async function searchNews(keywords: string[], fetchImpl: FetchLike, o: { max?: number; timespan?: string } = {}): Promise<Evidence[]> {
  if (keywords.length < 2) return [];
  const query = keywords.map((k) => (/\s/.test(k) ? `"${k}"` : k)).join(" ");
  const p = new URLSearchParams({ query, mode: "artlist", format: "json", maxrecords: "25", sort: "hybridrel", timespan: o.timespan ?? "12m" });
  const res = await fetchWithTimeout(fetchImpl, `${BASE}?${p.toString()}`, 15_000);
  // 429: GDELT limita a una consulta cada 5 segundos por dirección IP, y los
  // servidores de Cloudflare comparten dirección (por eso, desde la 2.12, consulta
  // primero el navegador de la persona).
  if (res.status === 429) throw new ConnectorError("gdelt", "limit");
  if (!res.ok) throw new ConnectorError("gdelt", `HTTP ${res.status}`);
  const text = await res.text();
  // Cuando limita las peticiones, GDELT responde con un texto, no con JSON.
  if (!text.trim().startsWith("{")) throw new ConnectorError("gdelt", "limit");
  try {
    return parseGdelt(JSON.parse(text), o.max ?? 5);
  } catch {
    throw new ConnectorError("gdelt", "bad_json");
  }
}
