/**
 * Uso determinista de las verificaciones publicadas (v2.5).
 *
 * La API de Google Fact Check devuelve datos estructurados: la frase revisada
 * y la conclusión del verificador («Falso», «Engañoso», «False»...). Si la
 * frase revisada es claramente la misma afirmación y la conclusión es
 * inequívoca, esa conclusión se usa directamente, sin depender de que la IA
 * copie una cita literal. Así no se pierde un desmentido que ya existe.
 *
 * Salvaguardas: se exige un alto solapamiento de palabras con contenido, y
 * no se aplica si una frase está negada y la otra no (para no invertir el
 * sentido: «X no contiene chips» frente a «X contiene chips»).
 */
import type { Evidence } from "./schemas";

export type RatingPolarity = "false" | "misleading" | "true" | null;

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const FALSE_RX = /\b(falso|falsa|bulo|fake|false|pants on fire|incorrect[oa]?|inventad[oa]|montaje|enganifa|fabricated|hoax|scam|estafa|no es cierto|not true|faux|falsch|manipulad[oa]|creado con ia|generado con ia|ai[- ]generated)\b/;
const MISLEADING_RX = /\b(enganos[oa]|misleading|sin contexto|fuera de contexto|falta contexto|missing context|out of context|exagerad[oa]|exaggerat\w*|parcialmente|partly|half[- ]true|medio verdad|media verdad|mostly false|mostly true|impreciso|imprecisa|mixed|mixto|dudoso|enganoso)\b/;
const TRUE_RX = /\b(verdadero|verdadera|cierto|cierta|true|correct[oa]?|correct|accurate|verdad|vrai|richtig)\b/;

/** Interpreta la conclusión textual de un verificador. */
export function ratingPolarity(rating: string | null | undefined): RatingPolarity {
  if (!rating) return null;
  const r = norm(rating);
  if (MISLEADING_RX.test(r)) return "misleading";
  if (FALSE_RX.test(r)) return "false";
  if (TRUE_RX.test(r)) return "true";
  return null;
}

const STOP = new Set(("el la los las un una unos unas de del al a en y o u que se su sus por para con sin sobre entre como mas menos muy ya si ha han " +
  "fue era es son esta estan ser estar hay este esta estos estas ese esa eso lo le les nos pero porque cuando donde desde hasta segun ante tras durante " +
  "tambien tan todo toda todos todas otro otra cada mismo dice dicen video foto imagen the a an of in on and or to is are was were be for with from by " +
  "that this it as at video photo image shows show muestra").split(" "));

/** Raíces de las palabras con contenido (prefijo de 5 letras, sin tildes). */
export function contentStems(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of norm(text).split(/[^a-z0-9ñ]+/)) {
    if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w)) continue;
    out.add(w.slice(0, 5));
  }
  return out;
}

/** Proporción de palabras con contenido de la frase más corta que aparecen en la otra. */
export function overlap(a: string, b: string): { ratio: number; shared: number } {
  const A = contentStems(a);
  const B = contentStems(b);
  if (!A.size || !B.size) return { ratio: 0, shared: 0 };
  let shared = 0;
  for (const x of A) if (B.has(x)) shared++;
  return { ratio: shared / Math.min(A.size, B.size), shared };
}

const NEG_RX = /\b(no|nunca|jamas|ningun[oa]?|tampoco|not|never|no es|isn't|doesn't|don't)\b/;
export const isNegated = (s: string) => NEG_RX.test(norm(s));

/** Frase revisada por el verificador, extraída del fragmento estructurado. */
export function reviewedClaim(e: Evidence): string {
  const m = /Afirmación revisada: "([\s\S]*?)"\. Conclusión:/.exec(e.fragment);
  return m?.[1] ?? e.title;
}

export interface FactcheckDecision {
  stance: "supports" | "contradicts";
  polarity: Exclude<RatingPolarity, null>;
  quote: string;
}

/**
 * Decide la postura de una verificación sin IA cuando es inequívoca.
 * @param llmSame lo que dijo la IA lectora («same», «variant», «different»...), si leyó.
 */
export function decideFactcheck(claimText: string, normalized: string, e: Evidence, llmSame?: string | null): FactcheckDecision | null {
  if (e.kind !== "factcheck") return null;
  const pol = ratingPolarity(e.rating);
  if (!pol) return null;
  const reviewed = reviewedClaim(e);
  const best = [overlap(claimText, reviewed), overlap(normalized, reviewed), overlap(claimText, e.title), overlap(normalized, e.title)]
    .reduce((a, b) => (b.ratio > a.ratio || (b.ratio === a.ratio && b.shared > a.shared) ? b : a));
  const llmAgrees = llmSame === "same" || llmSame === "variant";
  const matches = best.shared >= 3 && (best.ratio >= 0.75 || (llmAgrees && best.ratio >= 0.5));
  if (!matches) return null;
  // Si una frase niega y la otra no, el sentido podría estar invertido: no se decide.
  if (isNegated(claimText) !== isNegated(reviewed)) return null;
  const quote = `Conclusión: ${e.rating}`;
  if (!e.fragment.includes(quote)) return null;
  return { stance: pol === "true" ? "supports" : "contradicts", polarity: pol, quote };
}

/** Matiz de una conclusión intermedia: «mayormente cierto» o «verdad a medias». */
export function ratingNuance(rating: string | null | undefined): "mostly_true" | "half_true" | null {
  if (!rating) return null;
  const r = norm(rating);
  if (/\b(mostly true|mayormente (verdadero|cierto)|en su mayoria (verdadero|cierto)|mayoritariamente (verdadero|cierto)|casi cierto)\b/.test(r)) return "mostly_true";
  if (/\b(half[- ]true|verdad a medias|medio verdad|media verdad|parcialmente (verdadero|cierto)|partly true|mixed|mixto)\b/.test(r)) return "half_true";
  return null;
}
