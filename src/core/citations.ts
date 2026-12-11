/**
 * Validación literal de citas: toda frase que el modelo dice extraer de una
 * evidencia (o del texto analizado) debe aparecer en ella. Si no aparece,
 * se descarta. Así el sistema no puede mostrar citas inventadas.
 */
import { normalizeForMatch } from "./sanitize";

/** Longitud mínima para que una cita sea informativa. */
export const MIN_QUOTE_LENGTH = 12;

export function quoteIsLiteral(quote: string, source: string): boolean {
  const q = normalizeForMatch(quote);
  if (q.length < MIN_QUOTE_LENGTH) return false;
  return normalizeForMatch(source).includes(q);
}

/** Busca la posición de una afirmación dentro del texto original (para resaltarla). */
export function locateSpan(claimText: string, original: string): [number, number] | null {
  const idx = original.indexOf(claimText);
  if (idx >= 0) return [idx, idx + claimText.length];
  // Búsqueda tolerante a mayúsculas y espacios.
  const lowerOriginal = original.toLowerCase();
  const lowerClaim = claimText.toLowerCase().replace(/\s+/g, " ").trim();
  const collapsed = lowerOriginal.replace(/\s+/g, " ");
  const j = collapsed.indexOf(lowerClaim);
  if (j < 0) return null;
  return [j, j + lowerClaim.length];
}
