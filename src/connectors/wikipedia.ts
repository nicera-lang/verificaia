/**
 * Contexto complementario: Wikipedia en español (API de MediaWiki, gratuita).
 * Se usa para contextualizar fenómenos (p. ej., «lluvia de animales» o
 * «delfín de río»): nunca decide por sí sola si una afirmación es cierta.
 */
import type { Evidence } from "../core/schemas";
import { sanitizeText } from "../core/sanitize";
import { ConnectorError, fetchWithTimeout, type FetchLike } from "./common";

const BASE = "https://es.wikipedia.org/w/api.php";

interface WikiPage { pageid?: number; title?: string; extract?: string; fullurl?: string; index?: number }

export function parseWikipedia(json: unknown, max = 2): Evidence[] {
  const pages = ((json ?? {}) as { query?: { pages?: WikiPage[] } }).query?.pages ?? [];
  const now = new Date().toISOString();
  return [...pages]
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
    .map((p) => ({ p, extract: sanitizeText(p.extract ?? "") }))
    .filter(({ p, extract }) => extract.length >= 80 && typeof p.pageid === "number" && /^https:\/\/es\.wikipedia\.org\//.test(p.fullurl ?? ""))
    .slice(0, max)
    .map(({ p, extract }) => ({
      id: `wiki_${p.pageid}`,
      kind: "reference" as const,
      source_name: "Wikipedia en español",
      url: p.fullurl!,
      title: sanitizeText(p.title ?? "").slice(0, 300),
      published_at: null,
      retrieved_at: now,
      fragment: extract.slice(0, 1_500),
      rating: null,
      data: null,
    }));
}

export async function searchWikipedia(query: string, fetchImpl: FetchLike, max = 2): Promise<Evidence[]> {
  const q = query.trim().slice(0, 120);
  if (q.length < 3) return [];
  const p = new URLSearchParams({
    action: "query", generator: "search", gsrsearch: q, gsrlimit: String(max + 1), prop: "extracts|info",
    exintro: "1", explaintext: "1", inprop: "url", format: "json", formatversion: "2", origin: "*",
  });
  const res = await fetchWithTimeout(fetchImpl, `${BASE}?${p.toString()}`, 6_000);
  if (!res.ok) throw new ConnectorError("wikipedia", `HTTP ${res.status}`);
  return parseWikipedia(await res.json(), max);
}
