/**
 * Conector de literatura biomédica: PubMed (NCBI E-utilities), gratuito.
 * Límite oficial: 3 peticiones/s sin clave, 10/s con clave (NCBI_API_KEY).
 * Se guardan título, revista, año, tipos de publicación y el resumen como
 * fragmento citable. Las publicaciones retractadas se marcan y no cuentan.
 */
import type { Evidence } from "../core/schemas";
import { sanitizeText } from "../core/sanitize";
import { decodeEntities } from "./article";
import { ConnectorError, fetchWithTimeout, type FetchLike } from "./common";

const BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

/** Tipos de publicación que cuentan como evidencia de alto nivel. */
export const HIGH_LEVEL_TYPES = ["Meta-Analysis", "Systematic Review", "Randomized Controlled Trial", "Practice Guideline", "Guideline"];
export const RETRACTED_TYPES = ["Retracted Publication", "Retraction of Publication"];

export interface PubMedOptions {
  apiKey?: string;
  email?: string;
  max?: number;
}

function params(o: PubMedOptions): string {
  const p = new URLSearchParams({ tool: "verificaia" });
  if (o.email) p.set("email", o.email);
  if (o.apiKey) p.set("api_key", o.apiKey);
  return p.toString();
}

const strip = (s: string) => sanitizeText(decodeEntities(s.replace(/<[^>]*>/g, " ")));

export function parsePubMedXml(xml: string): Evidence[] {
  const out: Evidence[] = [];
  const now = new Date().toISOString();
  for (const m of xml.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)) {
    const a = m[1] ?? "";
    const pmid = /<PMID[^>]*>(\d+)<\/PMID>/.exec(a)?.[1];
    if (!pmid) continue;
    const title = strip(/<ArticleTitle[^>]*>([\s\S]*?)<\/ArticleTitle>/.exec(a)?.[1] ?? "");
    const journal = strip(/<Journal>[\s\S]*?<Title>([\s\S]*?)<\/Title>/.exec(a)?.[1] ?? "");
    const pubDate = /<PubDate>([\s\S]*?)<\/PubDate>/.exec(a)?.[1] ?? "";
    const year = /<Year>(\d{4})<\/Year>/.exec(pubDate)?.[1] ?? /(\d{4})/.exec(pubDate)?.[1] ?? null;
    const types = [...a.matchAll(/<PublicationType[^>]*>([^<]+)<\/PublicationType>/g)].map((t) => strip(t[1] ?? ""));
    const abstract = [...a.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)]
      .map((t) => {
        const label = /Label="([^"]+)"/.exec(t[1] ?? "")?.[1];
        return `${label ? `${label}: ` : ""}${strip(t[2] ?? "")}`;
      })
      .join(" ");
    if (!abstract) continue; // sin resumen no hay fragmento citable
    const retracted = types.some((t) => RETRACTED_TYPES.includes(t));
    out.push({
      id: `pm_${pmid}`,
      kind: "scientific",
      source_name: journal ? `PubMed · ${journal}`.slice(0, 200) : "PubMed",
      url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      title: title.slice(0, 400),
      published_at: year,
      retrieved_at: now,
      fragment: `${title}. ${abstract}`.slice(0, 2_000),
      rating: retracted ? "Publicación retractada" : null,
      data: null,
      pub_types: types.slice(0, 20),
    });
  }
  return out;
}

/** Busca en PubMed con una consulta en inglés y devuelve hasta `max` artículos con resumen. */
export async function searchPubMed(englishQuery: string, fetchImpl: FetchLike, o: PubMedOptions = {}): Promise<Evidence[]> {
  const max = o.max ?? 3;
  const term = `(${englishQuery}) AND hasabstract`;
  const search = `${BASE}/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=${max}&term=${encodeURIComponent(term)}&${params(o)}`;
  const res = await fetchWithTimeout(fetchImpl, search, 8_000);
  if (!res.ok) throw new ConnectorError("pubmed", `HTTP ${res.status}`);
  const ids = ((await res.json()) as { esearchresult?: { idlist?: string[] } }).esearchresult?.idlist ?? [];
  if (ids.length === 0) return [];
  const fetchUrl = `${BASE}/efetch.fcgi?db=pubmed&retmode=xml&id=${ids.map(encodeURIComponent).join(",")}&${params(o)}`;
  const res2 = await fetchWithTimeout(fetchImpl, fetchUrl, 10_000);
  if (!res2.ok) throw new ConnectorError("pubmed", `HTTP ${res2.status}`);
  return parsePubMedXml(await res2.text());
}

/* ------------------------------------------------------------------ */
/* Temas sensibles                                                     */
/* ------------------------------------------------------------------ */

const HEALTH = ["vacuna", "virus", "covid", "cáncer", "cancer", "enfermedad", "medicamento", "fármaco", "tratamiento", "salud", "infección", "dieta", "nutrición", "autismo", "síntoma", "pandemia", "epidemia", "antibiótico", "diabetes", "corazón", "cura ", "curar", "tóxico", "embarazo",
  // 3.1: temas de salud que antes no se detectaban (colesterol, digestión, «detox», ADN…).
  "colesterol", "estómago", "digesti", "intestin", "toxina", "detox", "alcalin", "adn", "arn ", "arn mensajero", "genétic",
  "mamograf", "mascarilla", "donante", "leucemia", "tumor", "alergia", "obesidad", "caloría", "vitamina", "suplemento",
  "homeopat", "remedio", "fertilidad", "hormona", "inmun", "cerebro", "demencia", "alzhéimer", "alzheimer", "hantavirus", "nipah", "vih",
  "fruta", "alimento", "aditivo", "radiación", "ondas", "5g", "wifi", "médic", "hospital", "fármac", "efectos secundarios"];
const ELECTORAL = ["elecciones", "electoral", "votos", "votación", "voto por correo", "urnas", "papeletas", "censo electoral", "pucherazo", "escrutinio"];
const LEGAL = ["es ilegal", "es legal", "ley obliga", "multa de", "delito", "boe", "código penal", "sanción de"];

export type SensitiveDomain = "salud" | "elecciones" | "derecho";

export function sensitiveDomain(text: string): SensitiveDomain | null {
  const t = ` ${text.toLowerCase()} `;
  if (HEALTH.some((w) => t.includes(w))) return "salud";
  if (ELECTORAL.some((w) => t.includes(w))) return "elecciones";
  if (LEGAL.some((w) => t.includes(w))) return "derecho";
  return null;
}
