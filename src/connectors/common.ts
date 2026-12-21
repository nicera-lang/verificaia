/** Utilidades comunes a los conectores. */

export type FetchLike = typeof fetch;

export const USER_AGENT = "VER-IA/2.11 (antes VerificaIA; +https://verificaia.nicera.workers.dev; https://github.com/nicera-lang/verificaia)";

export async function shortHash(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** fetch con tiempo máximo; los conectores nunca bloquean un análisis indefinidamente. */
export async function fetchWithTimeout(fetchImpl: FetchLike, url: string, ms: number, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal, headers: { "user-agent": USER_AGENT, ...(init?.headers ?? {}) } });
  } finally {
    clearTimeout(timer);
  }
}

export class ConnectorError extends Error {
  constructor(readonly connector: string, message: string) {
    super(`${connector}: ${message}`);
  }
}
