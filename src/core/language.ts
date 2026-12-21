/**
 * Detección aproximada del idioma de un texto (sin servicios externos), por
 * palabras muy frecuentes de cada idioma. Sirve para avisar a la persona y
 * para elegir cómo buscar; nunca decide el resultado de una verificación.
 */
export type LangCode = "es" | "en" | "pt" | "fr" | "it" | "de" | "ca";

export const LANG_NAME: Record<LangCode, string> = {
  es: "español", en: "inglés", pt: "portugués", fr: "francés", it: "italiano", de: "alemán", ca: "catalán",
};

const MARKERS: Record<LangCode, string[]> = {
  es: "el la los las de que y en un una por con para del se no es al lo como más pero sus fue han está hay".split(" "),
  en: "the and of to in is that for it with as was on are be by this have from or which has were not".split(" "),
  pt: "o a os as de que e em um uma do da dos das para com não por mais foi são está uma também ao pelo".split(" "),
  fr: "le la les de des et en un une du que est pour dans pas sur au avec ce qui sont par plus été".split(" "),
  it: "il la le di che e in un una del della per con non è sono gli dei più anche alla nel ha".split(" "),
  de: "der die das und in den von zu mit ist nicht ein eine des auf für sich dem im auch wurde sind".split(" "),
  ca: "el la els les de que i en un una per amb del al és no més són va hi ha aquest aquesta pel als".split(" "),
};

export interface LanguageGuess { code: LangCode; name: string; confident: boolean }

export function detectLanguage(text: string): LanguageGuess {
  const words = text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean).slice(0, 400);
  const scores = (Object.keys(MARKERS) as LangCode[]).map((code) => {
    const set = new Set(MARKERS[code]);
    return { code, score: words.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0) };
  });
  // Rasgos ortográficos que ayudan a separar idiomas cercanos.
  const bonus = (code: LangCode, rx: RegExp, pts: number) => { const s = scores.find((x) => x.code === code)!; s.score += (text.match(rx)?.length ?? 0) * pts; };
  bonus("es", /ñ|¿|¡|ción\b/gi, 2);
  bonus("pt", /ção\b|ões\b|ã|õ/gi, 2);
  bonus("ca", /l·l|ny\b|\bdels\b|\bperò\b/gi, 2);
  bonus("fr", /\b(l'|d'|qu')|ç|œ/gi, 1);
  bonus("de", /ß|ä|ö|ü/gi, 1);
  scores.sort((a, b) => b.score - a.score);
  const [best, second] = scores;
  if (!best || best.score === 0) return { code: "es", name: LANG_NAME.es, confident: false };
  const confident = best.score >= 3 && best.score >= (second?.score ?? 0) * 1.5;
  return { code: best.code, name: LANG_NAME[best.code], confident };
}
