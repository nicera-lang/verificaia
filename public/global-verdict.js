// VER-ÍA – valoración global de un texto con varias afirmaciones.
//
// Un texto (noticia, mensaje, publicación) puede contener varias afirmaciones
// con resultados distintos. La valoración global resume el conjunto: basta con
// un bulo o un dato falso para que el texto presente desinformación. Se usa el
// sentido de la Comisión Europea («información verificablemente falsa o
// engañosa»); VER-ÍA no juzga la intención de quien lo escribe o lo comparte.
// Lo usan la página principal, la tarjeta para compartir y resultado.html.

export const NEGATIVE_KEYS = new Set(["bulo", "falso"]);
export const MISLEADING_KEYS = new Set(["enganoso", "parcialmente_cierto"]);
export const TRUE_KEYS = new Set(["verdadero", "mayoritariamente_cierto"]);
export const UNCHECKABLE_KEYS = new Set(["opinion", "prediccion", "humor", "no_verificable"]);

/** Valoración global a partir de las claves de veredicto de cada afirmación. */
export function globalAssessment(keys) {
  const n = keys.length;
  const neg = keys.filter((k) => NEGATIVE_KEYS.has(k)).length;
  const mis = keys.filter((k) => MISLEADING_KEYS.has(k)).length;
  const ok = keys.filter((k) => TRUE_KEYS.has(k)).length;
  const unc = keys.filter((k) => UNCHECKABLE_KEYS.has(k)).length;
  const open = n - neg - mis - ok - unc; // no verificado o en disputa
  const de = (x) => (n > 1 ? `${x} de ${n} afirmaciones` : "la afirmación");
  if (neg) return { key: "desinformacion", tone: "danger", word: "Contiene desinformación",
    why: n > 1 ? `${de(neg)} ${neg === 1 ? "es un bulo o un dato falso" : "son bulos o datos falsos"}. Basta con una para que el texto, en conjunto, desinforme, aunque el resto sea cierto.` : "Es un bulo o un dato falso.",
    advice: "No lo compartas. Si quieres responder, enlaza el desmentido o el dato oficial." };
  if (mis) return { key: "enganoso", tone: "warning", word: "Contiene información engañosa",
    why: `${n > 1 ? `${de(mis)} ${mis === 1 ? "es engañosa o solo cierta en parte" : "son engañosas o solo ciertas en parte"}` : "Es engañosa o solo cierta en parte"}: puede llevar a conclusiones equivocadas.`,
    advice: "Compártelo solo con el contexto que le falta." };
  if (ok && !open) return { key: "sin_desinformacion", tone: "success", word: "Sin desinformación detectada",
    why: n > 1 ? `Las afirmaciones comprobables coinciden con las fuentes${unc ? ` (${unc} ${unc === 1 ? "es opinión o no se puede comprobar" : "son opiniones o no se pueden comprobar"})` : ""}.` : "Coincide con las fuentes.",
    advice: "Aun así, fíjate en la fecha y en quién lo publica." };
  if (ok && open) return { key: "en_parte", tone: "neutral", word: "Comprobado solo en parte",
    why: `${ok} de ${n} afirmaciones coinciden con las fuentes, pero ${open} no se han podido comprobar. No se ha encontrado desinformación en lo comprobado.`,
    advice: "Antes de compartirlo, comprueba lo que queda pendiente." };
  if (open) return { key: "sin_comprobar", tone: "neutral", word: "No se ha podido comprobar",
    why: "No hay pruebas suficientes ni a favor ni en contra. No significa que sea falso.",
    advice: "No lo compartas hasta comprobarlo." };
  return { key: "sin_datos", tone: "info", word: "No contiene datos comprobables",
    why: "Son opiniones, predicciones, humor o frases sin datos que se puedan contrastar.", advice: "Léelo como lo que es: una opinión o un contenido no informativo." };
}


/** Clave del veredicto a partir de la palabra que se muestra (para los enlaces compartidos). */
const WORD_KEY = {
  Bulo: "bulo", Falso: "falso", Engañoso: "enganoso", "Parcialmente cierto": "parcialmente_cierto",
  "Mayoritariamente cierto": "mayoritariamente_cierto", Verdadero: "verdadero", "No verificado": "no_verificado",
  "En disputa": "en_disputa", Opinión: "opinion", Predicción: "prediccion", Humor: "humor", "No verificable": "no_verificable",
};
export const keyOfWord = (w) => WORD_KEY[w] ?? "no_verificado";
