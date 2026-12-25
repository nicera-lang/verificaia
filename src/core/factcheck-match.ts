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
import { compareProposition, isNegative, matchLevel, type MatchLevel, type PropositionDifference } from "./proposition";

export type RatingPolarity = "false" | "misleading" | "true" | null;

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const FALSE_RX = /\b(falso|falsa|bulo|fake|false|pants on fire|incorrect[oa]?|inventad[oa]|montaje|enganifa|fabricated|hoax|scam|estafa|no es cierto|not true|faux|falsch|manipulad[oa]|creado con ia|generado con ia|ai[- ]generated)\b/;
const MISLEADING_RX = /\b(enganos[oa]|misleading|sin contexto|fuera de contexto|falta contexto|missing context|out of context|exagerad[oa]|exaggerat\w*|parcialmente|partly|half[- ]true|medio verdad|media verdad|mostly false|mostly true|impreciso|imprecisa|mixed|mixto|dudoso|enganoso|alerta|contexto|necesita contexto|needs context|desinfo|desinformacion|descontextualizad[oa]|sacad[oa] de contexto)\b/;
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

/** 3.3: polaridad por paridad de negaciones (la doble negación afirma). */
export const isNegated = (s: string) => isNegative(s);

/** Frase revisada por el verificador, extraída del fragmento estructurado. */
export function reviewedClaim(e: Evidence): string {
  const m = /Afirmación revisada: "([\s\S]*?)"\. Conclusión:/.exec(e.fragment);
  return m?.[1] ?? e.title;
}

/** Proporción de las palabras con contenido de la AFIRMACIÓN que aparecen en el otro texto. */
export function claimCoverage(claim: string, other: string): number {
  const A = contentStems(claim);
  const B = contentStems(other);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const x of A) if (B.has(x)) shared++;
  return shared / A.size;
}

/** Titular de desmentido que da el dato correcto: «No, … : …», «… no es …, sino …», «Es falso que …». */
export function looksLikeCorrection(title: string): boolean {
  const t = norm(title);
  return /^(no[,:]|no es |es falso|falso[:,]|bulo[:,])/.test(t) || /\b(sino|en realidad|lo que (si|realmente))\b/.test(t) || /[:;] /.test(title);
}

/**
 * 3.3: diferencias de proposición entre la afirmación y lo que revisó el verificador.
 * Se compara con el texto original y con la versión normalizada (que puede ser una
 * traducción) y se queda la comparación con menos diferencias, para no penalizar el
 * idioma; la polaridad, en cambio, debe coincidir en las dos.
 */
export function factcheckDifferences(claimText: string, normalized: string, e: Evidence): PropositionDifference[] {
  const reviewed = reviewedClaim(e);
  const a = compareProposition(claimText, reviewed);
  const b = compareProposition(normalized || claimText, reviewed);
  const best = a.length <= b.length ? a : b;
  const polarity = [...a, ...b].find((d) => d.kind === "polaridad");
  const all = polarity && !best.some((d) => d.kind === "polaridad") ? [polarity, ...best] : best;
  // Sin frase revisada solo hay titular, que es el DESMENTIDO («No, … sino …»): su
  // polaridad, sus cifras y su modo son los de la corrección. Solo se comparan la fecha
  // y el lugar, que sí deben coincidir.
  if (!/Afirmación revisada: "/.test(e.fragment)) return all.filter((d) => d.kind === "fecha" || d.kind === "lugar" || d.kind === "sujeto");
  return all;
}

/** 3.4: nivel de coincidencia de una verificación con la afirmación, y sus diferencias. */
export function factcheckMatch(claimText: string, normalized: string, e: Evidence): { level: MatchLevel; diffs: PropositionDifference[] } {
  const diffs = factcheckDifferences(claimText, normalized, e);
  const target = reviewedClaim(e);
  const o = [overlap(claimText, target), overlap(normalized || claimText, target)].reduce((a, b) => (b.ratio > a.ratio ? b : a));
  const cov = Math.max(claimCoverage(claimText, target), claimCoverage(normalized || claimText, target));
  return { level: matchLevel(diffs, o.ratio, cov, o.shared), diffs };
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
  // 3.2: la conclusión del verificador se aplica a la AFIRMACIÓN REVISADA (el bulo), no al
  // titular. El titular de un desmentido suele contener el dato correcto («Suiza no prohíbe
  // la mamografía: la recomienda desde los 50»): compararlo con el titular trasladaba el
  // «Falso» a afirmaciones verdaderas. Solo si no hay afirmación revisada se usa el titular.
  const hasReviewed = reviewed !== e.title;
  const targets = hasReviewed ? [reviewed] : [e.title];
  const best = targets.flatMap((t) => [overlap(claimText, t), overlap(normalized, t)])
    .reduce((a, b) => (b.ratio > a.ratio || (b.ratio === a.ratio && b.shared > a.shared) ? b : a));
  // La afirmación de la persona debe estar contenida en lo revisado, no solo compartir el tema.
  const coverage = Math.max(...targets.map((t) => claimCoverage(claimText, t)), ...targets.map((t) => claimCoverage(normalized, t)));
  const llmAgrees = llmSame === "same" || llmSame === "variant";
  const matches = best.shared >= 3 && coverage >= 0.5 && (best.ratio >= 0.75 || (llmAgrees && best.ratio >= 0.5));
  if (!hasReviewed && looksLikeCorrection(e.title)) return null;
  if (!matches) return null;
  // 3.3: solo es prueba directa si es la MISMA proposición (polaridad, cifras, fechas,
  // lugar, condiciones y modalidad). Si difiere en algo, es contexto: no se decide.
  if (factcheckDifferences(claimText, normalized, e).length) return null;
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
