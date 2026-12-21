/**
 * Conector de verificaciones previas: Google Fact Check Tools – Claim Search API.
 * Devuelve verificaciones publicadas con ClaimReview por organizaciones de
 * fact-checking (por ejemplo, las que publiquen ese marcado en España).
 * Solo se guardan metadatos, la conclusión y el enlace; nunca el artículo.
 */
import type { Evidence } from "../core/schemas";
import { sanitizeText } from "../core/sanitize";
import { ConnectorError, fetchWithTimeout, shortHash, type FetchLike } from "./common";

const ENDPOINT = "https://factchecktools.googleapis.com/v1alpha1/claims:search";

interface ApiClaim {
  text?: string;
  claimant?: string;
  claimDate?: string;
  claimReview?: {
    publisher?: { name?: string; site?: string };
    url?: string;
    title?: string;
    reviewDate?: string;
    textualRating?: string;
    languageCode?: string;
  }[];
}

export async function searchFactChecks(
  query: string,
  apiKey: string,
  fetchImpl: FetchLike = fetch,
  languageCode: string | null = "es",
  max = 5,
): Promise<Evidence[]> {
  const url = new URL(ENDPOINT);
  url.searchParams.set("query", query.slice(0, 300));
  if (languageCode) url.searchParams.set("languageCode", languageCode);
  url.searchParams.set("pageSize", String(max));
  url.searchParams.set("key", apiKey);
  const res = await fetchWithTimeout(fetchImpl, url.toString(), 8_000);
  if (!res.ok) throw new ConnectorError("factcheck", `HTTP ${res.status}`);
  const body = (await res.json()) as { claims?: ApiClaim[] };
  const out: Evidence[] = [];
  const now = new Date().toISOString();
  for (const c of body.claims ?? []) {
    for (const r of c.claimReview ?? []) {
      if (!r.url || !/^https?:\/\//.test(r.url)) continue;
      const publisher = sanitizeText(r.publisher?.name || r.publisher?.site || "Verificador");
      const claimText = sanitizeText(c.text ?? "").slice(0, 600);
      const rating = r.textualRating ? sanitizeText(r.textualRating).slice(0, 200) : null;
      out.push({
        id: `fc_${await shortHash(r.url)}`,
        kind: "factcheck",
        source_name: publisher,
        url: r.url,
        title: sanitizeText(r.title ?? claimText).slice(0, 400),
        published_at: r.reviewDate ?? null,
        retrieved_at: now,
        fragment: `Afirmación revisada: "${claimText}". Conclusión: ${rating ?? "sin conclusión publicada"}.`,
        rating,
        data: null,
      });
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** Verificación de ejemplo del modo demostración (ficticia y señalada como tal). */
export async function demoFactChecks(query: string): Promise<Evidence[]> {
  const lower = query.toLowerCase();
  if (!lower.includes("vacuna") && !lower.includes("5g")) return [];
  return [
    {
      id: "fc_demo01",
      kind: "factcheck",
      source_name: "Verificador de ejemplo (modo demostración)",
      url: "https://example.org/verificacion-de-ejemplo",
      title: "Ejemplo: las vacunas no contienen chips 5G",
      published_at: "2021-05-01",
      retrieved_at: new Date().toISOString(),
      fragment: 'Afirmación revisada: "Las vacunas contienen chips 5G". Conclusión: Falso.',
      rating: "Falso",
      data: null,
    },
  ];
}

/**
 * Enlaces de búsqueda directa en verificadores españoles. No dependen de
 * ninguna API ni acuerdo: abren una búsqueda limitada a su sitio web.
 */
export const VERIFIER_SITES = [
  { name: "Newtral", site: "newtral.es" },
  { name: "Maldita.es", site: "maldita.es" },
  { name: "EFE Verifica", site: "verifica.efe.com" },
] as const;

/**
 * Google Fact Check Explorer: buscador público de verificaciones de todo el
 * mundo. VerificaIA ya consulta sus mismos datos mediante la API Claim Search;
 * el enlace permite a la persona ver la búsqueda completa y probar otras palabras.
 */
export const FACTCHECK_EXPLORER = "https://toolbox.google.com/factcheck/explorer";
export function explorerSearchUrl(query: string): string {
  const q = query.replace(/[;/\\?#]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150);
  return q ? `${FACTCHECK_EXPLORER}/search/${encodeURIComponent(q)};hl=es` : `${FACTCHECK_EXPLORER}?hl=es`;
}

export function verifierSearchLinks(query: string): { name: string; url: string }[] {
  const q = query.slice(0, 200);
  return [
    { name: "Google Fact Check Explorer", url: explorerSearchUrl(q) },
    ...VERIFIER_SITES.map((v) => ({
      name: v.name,
      url: `https://duckduckgo.com/?q=${encodeURIComponent(`site:${v.site} ${q}`)}`,
    })),
  ];
}
