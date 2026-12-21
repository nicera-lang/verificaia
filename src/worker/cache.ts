/**
 * Caché en memoria de respuestas de FUENTES PÚBLICAS (estadísticas oficiales,
 * verificaciones publicadas, PubMed). Nunca guarda textos de las personas:
 * solo respuestas GET de estos servicios, que son iguales para cualquiera.
 *
 * Primera capa: memoria de cada instancia del Worker; se pierde al reiniciarse.
 * Segunda capa (desde la 2.8): Cache API de Cloudflare, útil con dominio propio.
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

function remember(key: string, e: Omit<Entry, "at" | "ttl">, ttl: number, now: () => number): void {
  store.set(key, { ...e, at: now(), ttl });
  while (store.size > MAX_ENTRIES) store.delete(store.keys().next().value as string);
}

/**
 * Segunda capa: Cache API de Cloudflare, compartida por las instancias de un
 * mismo centro de datos. Según la documentación de Cloudflare solo es
 * funcional con dominio propio; en workers.dev o en pruebas no hace nada.
 * La clave es la URL pública consultada, sin los parámetros de clave de API.
 */
const sharedCache = (): Cache | null => {
  try {
    return (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default ?? null;
  } catch {
    return null;
  }
};
const sharedKey = (key: string) => {
  const u = new URL(key);
  for (const p of ["key", "api_key", "apikey"]) u.searchParams.delete(p);
  return u.toString();
};
async function sharedGet(key: string): Promise<Omit<Entry, "at" | "ttl"> | null> {
  const c = sharedCache();
  if (!c) return null;
  try {
    const r = await c.match(sharedKey(key));
    if (!r) return null;
    return { status: r.status, contentType: r.headers.get("content-type") ?? "", body: await r.text() };
  } catch {
    return null;
  }
}
async function sharedPut(key: string, e: Omit<Entry, "at" | "ttl">, ttl: number): Promise<void> {
  const c = sharedCache();
  if (!c) return;
  try {
    await c.put(sharedKey(key), new Response(e.body, { status: e.status, headers: { "content-type": e.contentType, "cache-control": `public, max-age=${Math.round(ttl / 1000)}` } }));
  } catch {
    // La caché compartida es opcional.
  }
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
    const shared = await sharedGet(key);
    if (shared) {
      remember(key, shared, ttl, now);
      return new Response(shared.body, { status: shared.status, headers: { "content-type": shared.contentType, "x-verificaia-cache": "shared" } });
    }
    const res = await base(input, init);
    if (!res.ok) return res;
    const body = await res.text();
    if (body.length <= MAX_BODY) {
      const entry = { status: res.status, contentType: res.headers.get("content-type") ?? "", body };
      remember(key, entry, ttl, now);
      await sharedPut(key, entry, ttl);
    }
    return new Response(body, { status: res.status, headers: res.headers });
  }) as typeof fetch;
}
