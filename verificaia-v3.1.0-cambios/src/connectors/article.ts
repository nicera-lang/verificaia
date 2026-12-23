/**
 * Lectura de una noticia o página pública a partir de su URL.
 * - Valida la URL en cada redirección (máximo 3).
 * - Respeta robots.txt y no elude muros de pago ni inicios de sesión.
 * - Limita tamaño (1 MB) y tiempo (10 s).
 * - Extrae texto, título, medio, autoría, fecha de publicación y de
 *   actualización, y URL canónica. Nunca ejecuta JavaScript de la página.
 */
import { isKnownFactcheckerUrl } from "../core/reliability";
import { robotsAllows, validatePublicUrl } from "../core/url";
import { sanitizeText } from "../core/sanitize";
import { ConnectorError, fetchWithTimeout, type FetchLike } from "./common";

export const MAX_HTML_BYTES = 1_000_000;
const MAX_REDIRECTS = 3;
const MAX_TEXT = 20_000;

export interface Article {
  requested_url: string;
  final_url: string;
  canonical_url: string | null;
  site_name: string | null;
  title: string | null;
  author: string | null;
  published_at: string | null;
  modified_at: string | null;
  lang: string | null;
  text: string;
  text_truncated: boolean;
  limitations: string[];
  /** La página es de un verificador profesional conocido (es una verificación, no el bulo). */
  is_factcheck_site?: boolean;
}

export class ArticleError extends Error {
  constructor(readonly code: "url_not_allowed" | "robots_disallowed" | "not_html" | "too_large" | "fetch_failed", message: string) {
    super(message);
  }
}

async function readLimited(res: Response, max: number): Promise<string> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > max) throw new ArticleError("too_large", "La página es demasiado grande para analizarla.");
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new ArticleError("too_large", "La página es demasiado grande para analizarla.");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder("utf-8").decode(all);
}

async function checkRobots(url: URL, fetchImpl: FetchLike): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(fetchImpl, `${url.origin}/robots.txt`, 4_000, { redirect: "follow" });
    if (!res.ok) return true; // sin robots.txt: permitido
    return robotsAllows(await readLimited(res, 200_000), url.pathname + url.search);
  } catch {
    return true;
  }
}

export async function fetchArticle(rawUrl: string, fetchImpl: FetchLike = fetch): Promise<Article> {
  const first = validatePublicUrl(rawUrl);
  if (!first.ok) throw new ArticleError("url_not_allowed", first.reason);
  let url = first.url;
  if (!(await checkRobots(url, fetchImpl))) {
    throw new ArticleError("robots_disallowed", "El sitio web no permite que herramientas automáticas lean esta página (robots.txt).");
  }
  let res: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    res = await fetchWithTimeout(fetchImpl, url.toString(), 10_000, {
      redirect: "manual",
      headers: { accept: "text/html,application/xhtml+xml" },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc || hop === MAX_REDIRECTS) throw new ArticleError("fetch_failed", "Demasiadas redirecciones.");
      const next = validatePublicUrl(new URL(loc, url).toString());
      if (!next.ok) throw new ArticleError("url_not_allowed", `La página redirige a una dirección no permitida: ${next.reason}`);
      if (url.protocol === "https:" && next.url.protocol === "http:") throw new ArticleError("url_not_allowed", "La página redirige de https a http.");
      url = next.url;
      continue;
    }
    break;
  }
  if (!res || !res.ok) {
    const status = res?.status ?? 0;
    throw new ArticleError(
      "fetch_failed",
      status === 401 || status === 403 ? "La página requiere iniciar sesión o suscripción; no se elude." : `La página respondió con un error (${status}).`,
    );
  }
  const type = res.headers.get("content-type") ?? "";
  if (!/text\/html|application\/xhtml/i.test(type)) throw new ArticleError("not_html", "La dirección no es una página web (HTML). Los PDF llegarán en la próxima versión.");
  const html = await readLimited(res, MAX_HTML_BYTES);
  const parsed = parseArticleHtml(html, url);
  const isFc = isKnownFactcheckerUrl(url.toString());
  if (isFc) parsed.limitations.unshift("Esta página es de un verificador profesional: es una verificación. Las afirmaciones que encuentre VER-ÍA pueden ser el bulo que la verificación desmiente, no lo que el verificador sostiene.");
  return { requested_url: rawUrl, final_url: url.toString(), ...parsed, is_factcheck_site: isFc };
}

/* ------------------------------------------------------------------ */
/* Extracción sin ejecutar nada de la página                           */
/* ------------------------------------------------------------------ */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»", ndash: "–", mdash: "—", hellip: "…", iexcl: "¡", iquest: "¿" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    const lower = e.toLowerCase();
    if (lower in ENTITIES) return ENTITIES[lower]!;
    const accents: Record<string, string> = { aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ" };
    return accents[e] ?? m;
  });
}

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

function meta(html: string, ...names: string[]): string | null {
  for (const n of names) {
    const esc = n.replace(/[:.]/g, "\\$&");
    const a = new RegExp(`<meta[^>]+(?:name|property|itemprop)=["']${esc}["'][^>]*content=["']([^"']+)["']`, "i").exec(html);
    const b = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:name|property|itemprop)=["']${esc}["']`, "i").exec(html);
    const v = a?.[1] ?? b?.[1];
    if (v) return decodeEntities(v).trim();
  }
  return null;
}

interface JsonLdArticle {
  author?: string | { name?: string } | { name?: string }[];
  datePublished?: string;
  dateModified?: string;
  headline?: string;
  publisher?: { name?: string };
}

function jsonLd(html: string): JsonLdArticle | null {
  const blocks = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const b of blocks) {
    try {
      const data = JSON.parse(b[1] ?? "") as unknown;
      const items = (Array.isArray(data) ? data : [data]).flatMap((d) => {
        const g = (d as { "@graph"?: unknown[] })["@graph"];
        return Array.isArray(g) ? g : [d];
      }) as Record<string, unknown>[];
      const art = items.find((i) => /Article|NewsArticle|ReportageNewsArticle|BlogPosting/.test(String(i["@type"] ?? "")));
      if (art) return art as JsonLdArticle;
    } catch {
      /* JSON-LD mal formado: se ignora */
    }
  }
  return null;
}

function authorName(a: JsonLdArticle["author"]): string | null {
  if (!a) return null;
  if (typeof a === "string") return a;
  if (Array.isArray(a)) return a.map((x) => x.name).filter(Boolean).join(", ") || null;
  return a.name ?? null;
}

const NOISE_RX = /<(script|style|noscript|template|svg|iframe|nav|header|footer|aside|form|button|figure)[\s\S]*?<\/\1>/gi;
/** Contenedores con clases o atributos típicos del cuerpo de una noticia. */
const BODY_HINT_RX = /<(div|section)[^>]+(itemprop=["']articleBody["']|class=["'][^"']*\b(entry-content|article-body|article__body|articleBody|post-content|single-content|content-body|story-body|news-body|cuerpo-noticia)\b[^"']*["'])[^>]*>/gi;

function paragraphsOf(fragment: string): string[] {
  const clean = fragment.replace(NOISE_RX, " ");
  return [...clean.matchAll(/<(p|h1|h2|h3|li|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map((m) => stripTags(m[2] ?? ""))
    .filter((t) => t.length >= 30);
}

/** Elige el fragmento de la página con más texto propio de la noticia. */
export function bestBodyText(html: string, title: string | null): string {
  const candidates: string[] = [];
  for (const m of html.matchAll(/<article\b[\s\S]*?<\/article>/gi)) candidates.push(m[0]);
  for (const m of html.matchAll(BODY_HINT_RX)) {
    // Desde el contenedor del cuerpo hasta el final del <article> o del <main> que lo incluye (o 60 000 caracteres).
    const start = m.index ?? 0;
    const rest = html.slice(start, start + 60_000);
    const end = rest.search(/<\/(article|main)>/i);
    candidates.push(end > 0 ? rest.slice(0, end) : rest);
  }
  const main = /<main[\s\S]*?<\/main>/i.exec(html)?.[0];
  if (main) candidates.push(main);
  // Desde el <h1> que coincide con el título hasta el final: útil cuando el cuerpo no está en <article>.
  if (title) {
    const key = stripTags(title).slice(0, 40).toLowerCase();
    for (const h of html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)) {
      if (key && stripTags(h[1] ?? "").toLowerCase().includes(key.slice(0, 25))) {
        candidates.push(html.slice(h.index ?? 0, (h.index ?? 0) + 80_000));
        break;
      }
    }
  }
  let best: string[] = [];
  let bestLen = 0;
  for (const c of candidates) {
    const paras = paragraphsOf(c);
    const len = paras.reduce((n, t) => n + t.length, 0);
    if (len > bestLen) {
      best = paras;
      bestLen = len;
    }
  }
  // Si ningún contenedor tiene texto suficiente, se usa la página entera ya limpia.
  if (bestLen < 300) {
    const all = paragraphsOf(html);
    const allLen = all.reduce((n, t) => n + t.length, 0);
    if (allLen > bestLen) best = all;
  }
  // Sin repetir párrafos (algunas plantillas duplican el titular o el resumen).
  return [...new Set(best)].join("\n\n");
}

export function parseArticleHtml(html: string, base: URL): Omit<Article, "requested_url" | "final_url"> {
  const limitations: string[] = [];
  const ld = jsonLd(html);
  const title = meta(html, "og:title", "twitter:title") ?? ld?.headline ?? (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ? stripTags(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)![1]!) : null);
  const canonicalRaw = /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i.exec(html)?.[1] ?? /<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i.exec(html)?.[1] ?? null;
  let canonical: string | null = null;
  if (canonicalRaw) {
    try {
      const c = new URL(decodeEntities(canonicalRaw), base);
      if (c.protocol === "https:" || c.protocol === "http:") canonical = c.toString();
    } catch {
      /* ignorar */
    }
  }
  const published = meta(html, "article:published_time", "datePublished", "pubdate", "date") ?? ld?.datePublished ?? null;
  const modified = meta(html, "article:modified_time", "og:updated_time", "dateModified") ?? ld?.dateModified ?? null;
  const author = meta(html, "author", "article:author") ?? authorName(ld?.author);
  const site = meta(html, "og:site_name", "application-name") ?? ld?.publisher?.name ?? null;
  const lang = /<html[^>]*\blang=["']([a-zA-Z-]+)["']/i.exec(html)?.[1] ?? null;

  // Texto: se elige el bloque con más texto propio. Muchas webs (p. ej., las de
  // WordPress) tienen antes del artículo otras etiquetas <article> pequeñas con
  // titulares destacados; tomar la primera mostraba siempre el mismo titular ajeno.
  let text = sanitizeText(bestBodyText(html, title));
  const truncated = text.length > MAX_TEXT;
  if (truncated) {
    text = text.slice(0, MAX_TEXT);
    limitations.push("El artículo es largo: se ha leído hasta 20.000 caracteres.");
  }
  if (text.length < 300) {
    limitations.push("Solo se pudo leer una parte pequeña del texto (puede estar tras un muro de pago o cargarse con JavaScript). No se eluden restricciones de acceso: pega el texto si tienes acceso legítimo.");
  }
  if (!published) limitations.push("La página no indica su fecha de publicación.");
  if (published && modified && published.slice(0, 10) !== modified.slice(0, 10)) {
    limitations.push("El artículo fue actualizado después de publicarse: comprueba qué versión se difundió.");
  }
  return {
    canonical_url: canonical,
    site_name: site ? sanitizeText(site).slice(0, 200) : null,
    title: title ? sanitizeText(title).slice(0, 400) : null,
    author: author ? sanitizeText(author).slice(0, 200) : null,
    published_at: published,
    modified_at: modified,
    lang,
    text,
    text_truncated: truncated,
    limitations,
  };
}
