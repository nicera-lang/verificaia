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
  if (j >= 0) return [j, j + lowerClaim.length];
  // 3.1: tolerante a comillas tipográficas, guiones y puntuación final, que la IA cambia a menudo.
  const loose = (t: string) => t.toLowerCase().replace(/[«»“”"'‘’]/g, "").replace(/[–—]/g, "-").replace(/\s+/g, " ");
  const lo = loose(original);
  const lc = loose(claimText).trim().replace(/[.;:,!?…]+$/u, "");
  if (lc.length >= 12) {
    const k = lo.indexOf(lc);
    if (k >= 0) return [k, k + lc.length];
  }
  return null;
}

const words = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[\p{L}\p{N}]{3,}/gu) ?? [];

/**
 * Frase del texto que mejor corresponde a una afirmación propuesta por la IA que
 * no está copiada literalmente (3.1). Devuelve la frase LITERAL del original si
 * comparte al menos el 60 % de las palabras significativas; si no, null.
 */
export function bestSentenceSpan(claimText: string, original: string): { text: string; span: [number, number] } | null {
  const target = new Set(words(claimText));
  if (target.size < 3) return null;
  let best: { text: string; span: [number, number]; score: number } | null = null;
  for (const m of original.matchAll(/[^.!?\n]+[.!?]?/g)) {
    const sentence = m[0].trim();
    if (sentence.length < 12) continue;
    const ws = new Set(words(sentence));
    const shared = [...target].filter((w) => ws.has(w)).length;
    const score = shared / target.size;
    if (!best || score > best.score) {
      const start = (m.index ?? 0) + m[0].indexOf(sentence);
      best = { text: sentence, span: [start, start + sentence.length], score };
    }
  }
  return best && best.score >= 0.6 ? { text: best.text, span: best.span } : null;
}
