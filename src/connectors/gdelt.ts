/**
 * Cobertura de prensa: GDELT DOC 2.0 API (gratuita, sin clave). Indexa noticias
 * de todo el mundo en más de 65 idiomas. Solo devuelve titular, dominio, fecha
 * de indexación, idioma y país: VerificaIA no descarga los artículos.
 *
 * Sirve para saber si un hecho nuevo lo cuentan medios y cuántos de forma
 * independiente. Un titular nunca es una prueba directa: es evidencia
 * indirecta de que algo se ha publicado. GDELT pide no hacer más de una
 * consulta cada pocos segundos; si limita o falla, se registra y se sigue.
 */
import type { Evidence } from "../core/schemas";
import { sanitizeText } from "../core/sanitize";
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

export async function searchNews(keywords: string[], fetchImpl: FetchLike, o: { max?: number; timespan?: string } = {}): Promise<Evidence[]> {
  if (keywords.length < 2) return [];
  const query = keywords.map((k) => (/\s/.test(k) ? `"${k}"` : k)).join(" ");
  const p = new URLSearchParams({ query, mode: "artlist", format: "json", maxrecords: "25", sort: "hybridrel", timespan: o.timespan ?? "12m" });
  const res = await fetchWithTimeout(fetchImpl, `${BASE}?${p.toString()}`, 15_000);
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
