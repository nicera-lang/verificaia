/**
 * Conector académico de reserva: Europe PMC (EMBL-EBI). Gratuito y sin clave.
 * Cubre sobre todo ciencias de la vida y biomedicina (incluye PubMed y PMC).
 *
 * Se usa cuando OpenAlex no responde (por ejemplo, si se agota su cupo
 * gratuito diario) o no devuelve trabajos con resumen. Se descartan los
 * trabajos sin resumen y los marcados como retractados o retractaciones.
 */
import type { Evidence } from "../core/schemas";
import { sanitizeText } from "../core/sanitize";
import { ConnectorError, fetchWithTimeout, type FetchLike } from "./common";

const BASE = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";

interface EpmcResult {
  id?: string;
  source?: string;
  doi?: string | null;
  title?: string | null;
  pubYear?: string | null;
  abstractText?: string | null;
  journalInfo?: { journal?: { title?: string | null } | null } | null;
  pubTypeList?: { pubType?: string[] | string | null } | null;
}

const RETRACTED = /retract/i;
const TYPE_MAP: Array<[RegExp, string]> = [
  [/meta-?analysis/i, "Meta-Analysis"],
  [/systematic review/i, "Systematic Review"],
  [/randomi[sz]ed controlled trial/i, "Randomized Controlled Trial"],
  [/practice guideline/i, "Practice Guideline"],
  [/^guideline$/i, "Guideline"],
  [/review/i, "Review"],
  [/preprint/i, "Preprint"],
  [/editorial/i, "Editorial"],
  [/letter/i, "Letter"],
  [/comment/i, "Comment"],
];

/** Quita etiquetas HTML que Europe PMC incluye a veces en títulos y resúmenes. */
function stripTags(s: string): string {
  return s.replace(/<[^>]{0,200}>/g, " ").replace(/\s+/g, " ").trim();
}

function mapTypes(raw: string[]): string[] {
  const out = new Set<string>();
  for (const t of raw) {
    for (const [re, name] of TYPE_MAP) if (re.test(t)) { out.add(name); break; }
  }
  if (!out.size) out.add("Journal Article");
  return [...out];
}

export function parseEuropePmc(json: unknown): Evidence[] {
  const results = ((json ?? {}) as { resultList?: { result?: EpmcResult[] } }).resultList?.result ?? [];
  const now = new Date().toISOString();
  const out: Evidence[] = [];
  for (const r of results) {
    const types = ([] as string[]).concat(r.pubTypeList?.pubType ?? []).filter((t) => typeof t === "string");
    if (types.some((t) => RETRACTED.test(t))) continue;
    const abstract = sanitizeText(stripTags(r.abstractText ?? ""));
    if (abstract.length < 80) continue;
    const id = String(r.id ?? "");
    const source = String(r.source ?? "");
    if (!/^[A-Za-z0-9]{1,30}$/.test(id) || !/^[A-Z]{2,6}$/.test(source)) continue;
    const doi = r.doi && /^10\.\d{4,9}\/\S{1,200}$/.test(r.doi) ? r.doi : null;
    const url = doi ? `https://doi.org/${doi}` : `https://europepmc.org/article/${source}/${id}`;
    const journal = sanitizeText(r.journalInfo?.journal?.title ?? "");
    const year = r.pubYear && /^\d{4}$/.test(r.pubYear) ? r.pubYear : null;
    out.push({
      id: `epmc_${source}_${id}`,
      kind: "scientific",
      source_name: `Europe PMC · ${journal || "publicación académica"}${year ? ` (${year})` : ""}`.slice(0, 200),
      url,
      title: sanitizeText(stripTags(r.title ?? "")).slice(0, 400) || "(sin título)",
      published_at: year,
      retrieved_at: now,
      fragment: abstract.slice(0, 2_000),
      rating: null,
      data: null,
      pub_types: mapTypes(types),
    });
  }
  return out;
}

export async function searchEuropePmc(englishQuery: string, fetchImpl: FetchLike, o: { email?: string; max?: number } = {}): Promise<Evidence[]> {
  const max = o.max ?? 3;
  const p = new URLSearchParams({
    query: `(${englishQuery}) AND HAS_ABSTRACT:y`,
    format: "json",
    resultType: "core",
    pageSize: String(Math.min(max * 2, 10)),
  });
  if (o.email) p.set("email", o.email);
  const res = await fetchWithTimeout(fetchImpl, `${BASE}?${p.toString()}`, 8_000);
  if (!res.ok) throw new ConnectorError("europepmc", `HTTP ${res.status}`);
  return parseEuropePmc(await res.json()).slice(0, max);
}
