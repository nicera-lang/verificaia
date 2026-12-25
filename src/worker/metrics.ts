/**
 * Métricas agregadas con Workers Analytics Engine (incluido en el plan gratuito).
 *
 * Qué se registra: la ruta de la API, el código de respuesta, el tipo de error,
 * el modo (live/demo), el veredicto y el número de afirmaciones o fuentes, y la
 * duración. Qué NO se registra nunca: textos, enlaces, afirmaciones, IP,
 * identificadores de persona ni cabeceras.
 */

export interface AnalyticsDataset {
  writeDataPoint(point: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void;
}

export interface MetricPoint {
  path: string;
  status: number;
  ms: number;
  mode?: string;
  error?: string | null;
  /** Veredicto o estado resultante (p. ej., "desmentida"); nunca texto libre. */
  outcome?: string | null;
  /** Número de afirmaciones o de fuentes, según la ruta. */
  count?: number;
  /** Titulares de verificadores encontrados por la búsqueda directa (3.3). */
  headlines?: number;
}

/** Solo se aceptan valores cortos y de un vocabulario cerrado (letras, números, _ - . /). */
const SAFE = /^[A-Za-z0-9_\-./]{1,64}$/;
const clean = (v: string | null | undefined): string => (v && SAFE.test(v) ? v : "");

export function recordMetric(ds: AnalyticsDataset | undefined, p: MetricPoint): void {
  if (!ds) return;
  try {
    ds.writeDataPoint({
      indexes: [clean(p.path) || "other"],
      blobs: [clean(p.path), String(p.status), clean(p.error), clean(p.mode), clean(p.outcome)],
      doubles: [p.ms, p.status, p.count ?? 0, p.headlines ?? 0],
    });
  } catch {
    // Las métricas nunca deben romper una respuesta.
  }
}
