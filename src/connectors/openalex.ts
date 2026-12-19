/**
 * Conector académico multidisciplinar: OpenAlex (catálogo abierto CC0 de más de
 * 250 millones de trabajos científicos de todas las disciplinas).
 *
 * Desde febrero de 2026 la API pide una clave gratuita (OPENALEX_API_KEY) con
 * un presupuesto diario; sin clave responde con un presupuesto muy pequeño.
 * Se guardan título, revista, año, tipo y el resumen como fragmento citable.
 * Se descartan los trabajos sin resumen, retractados o de revistas marcadas
 * como posiblemente secuestradas («hijacked»).
 */
import type { Evidence } from "../core/schemas";
import { sanitizeText } from "../core/sanitize";
import { ConnectorError, fetchWithTimeout, type FetchLike } from "./common";

const BASE = "https://api.openalex.org/works";
const SELECT = "id,doi,title,publication_year,type,cited_by_count,is_retracted,primary_location,abstract_inverted_index";

interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  title?: string | null;
  publication_year?: number | null;
  type?: string | null;
  cited_by_count?: number | null;
  is_retracted?: boolean | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  primary_location?: {
    landing_page_url?: string | null;
    source?: { display_name?: string | null; is_suspected_hijacked?: boolean | null } | null;
  } | null;
}

/** Reconstruye el resumen a partir del índice invertido de OpenAlex. */
export function rebuildAbstract(index: Record<string, number[]> | null | undefined): string {
  if (!index) return "";
  const words: string[] = [];
  for (const [word, positions] of Object.entries(index)) {
    for (const p of positions) if (Number.isInteger(p) && p >= 0 && p < 5_000) words[p] = word;
  }
  return words.filter(Boolean).join(" ");
}

const TYPE_MAP: Record<string, string> = { review: "Review", article: "Journal Article", "book-chapter": "Book Chapter", book: "Book", preprint: "Preprint", editorial: "Editorial", letter: "Letter" };

export function parseOpenAlex(json: unknown): Evidence[] {
  const results = ((json ?? {}) as { results?: OpenAlexWork[] }).results ?? [];
  const now = new Date().toISOString();
  const out: Evidence[] = [];
  for (const w of results) {
    const abstract = sanitizeText(rebuildAbstract(w.abstract_inverted_index));
    if (!abstract || abstract.length < 80) continue; // sin resumen no hay fragmento citable
    if (w.is_retracted) continue;
    if (w.primary_location?.source?.is_suspected_hijacked) continue;
    const idShort = String(w.id ?? "").split("/").pop() ?? "";
    if (!/^W\d+$/.test(idShort)) continue;
    const url = w.doi ?? w.primary_location?.landing_page_url ?? `https://openalex.org/${idShort}`;
    if (!/^https:\/\//.test(url)) continue;
    const journal = sanitizeText(w.primary_location?.source?.display_name ?? "");
    const year = w.publication_year ? String(w.publication_year) : null;
    out.push({
      id: `oa_${idShort}`,
      kind: "scientific",
      source_name: `OpenAlex · ${journal || "publicación académica"}${year ? ` (${year})` : ""}`.slice(0, 200),
      url,
      title: sanitizeText(w.title ?? "").slice(0, 400) || "(sin título)",
      published_at: year,
      retrieved_at: now,
      fragment: abstract.slice(0, 2_000),
      rating: null,
      data: null,
      pub_types: [TYPE_MAP[w.type ?? ""] ?? "Journal Article"],
    });
  }
  return out;
}

export interface OpenAlexOptions {
  apiKey?: string;
  email?: string;
  max?: number;
}

export async function searchOpenAlex(englishQuery: string, fetchImpl: FetchLike, o: OpenAlexOptions = {}): Promise<Evidence[]> {
  const p = new URLSearchParams({ search: englishQuery, per_page: String(Math.min((o.max ?? 3) * 2, 10)), select: SELECT });
  if (o.apiKey) p.set("api_key", o.apiKey);
  if (o.email) p.set("mailto", o.email);
  const res = await fetchWithTimeout(fetchImpl, `${BASE}?${p.toString()}`, 8_000);
  if (!res.ok) throw new ConnectorError("openalex", `HTTP ${res.status}`);
  return parseOpenAlex(await res.json()).slice(0, o.max ?? 3);
}
