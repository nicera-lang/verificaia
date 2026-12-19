/**
 * Caché en memoria de respuestas de FUENTES PÚBLICAS (estadísticas oficiales,
 * verificaciones publicadas, PubMed). Nunca guarda textos de las personas:
 * solo respuestas GET de estos servicios, que son iguales para cualquiera.
 *
 * Vive en la memoria de cada instancia del Worker (no necesita dominio propio
 * ni almacenamiento de pago); se pierde al reiniciarse, lo cual es aceptable.
 */
const TTL_MS: Record<string, number> = {
  "ec.europa.eu": 6 * 3600_000,
  "servicios.ine.es": 6 * 3600_000,
  "eutils.ncbi.nlm.nih.gov": 6 * 3600_000,
  "factchecktools.googleapis.com": 1 * 3600_000,
  "api.openalex.org": 6 * 3600_000,
  "www.ebi.ac.uk": 6 * 3600_000,
  "api.gdeltproject.org": 1 * 3600_000,
  "es.wikipedia.org": 6 * 3600_000,
};
const MAX_ENTRIES = 300;
const MAX_BODY = 1_000_000;

interface Entry {
  at: number;
  ttl: number;
  status: number;
  contentType: string;
  body: string;
}
const store = new Map<string, Entry>();

export function clearPublicCache(): void {
  store.clear();
}

export function withPublicCache(base: typeof fetch, now: () => number = Date.now): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const ttl = TTL_MS[url.hostname];
    if (method !== "GET" || !ttl) return base(input, init);
    const key = url.toString();
    const hit = store.get(key);
    if (hit && now() - hit.at < hit.ttl) {
      // Se renueva su posición para que lo más usado permanezca (LRU).
      store.delete(key);
      store.set(key, hit);
      return new Response(hit.body, { status: hit.status, headers: { "content-type": hit.contentType, "x-verificaia-cache": "hit" } });
    }
    const res = await base(input, init);
    if (!res.ok) return res;
    const body = await res.text();
    if (body.length <= MAX_BODY) {
      store.set(key, { at: now(), ttl, status: res.status, contentType: res.headers.get("content-type") ?? "", body });
      while (store.size > MAX_ENTRIES) store.delete(store.keys().next().value as string);
    }
    return new Response(body, { status: res.status, headers: res.headers });
  }) as typeof fetch;
}
