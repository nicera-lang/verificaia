/**
 * Saneado de texto antes de enviarlo a un modelo o mostrarlo.
 * Elimina caracteres de control, caracteres invisibles y marcas
 * bidireccionales que se usan para ocultar instrucciones (prompt injection).
 */

// Caracteres de control C0/C1 salvo tabulador, salto de línea y retorno.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
// Ancho cero, marcas de dirección, aislamientos bidi, BOM, separadores invisibles.
const INVISIBLE = /[​-‏‪-‮⁠-⁤⁦-⁩﻿­]/g;
// Bloque Unicode de etiquetas (U+E0000–U+E007F), usado para texto oculto.
const TAG_CHARS = /[\u{E0000}-\u{E007F}]/gu;

export function sanitizeText(input: string): string {
  return input
    .normalize("NFC")
    .replace(TAG_CHARS, "")
    .replace(INVISIBLE, "")
    .replace(CONTROL, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Indica si el texto saneado difiere del original por contenido oculto. */
export function hadHiddenContent(input: string): boolean {
  const normalized = input.normalize("NFC");
  return TAG_CHARS.test(normalized) || /[​-‏‪-‮⁦-⁩]/.test(normalized);
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignor[ae]\s+(todas\s+)?(las\s+)?(instrucciones|indicaciones)/i,
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /olvida\s+(todo|las\s+instrucciones)/i,
  /\b(system|sistema)\s*prompt\b/i,
  /responde\s+(siempre\s+)?(que\s+)?(es\s+)?(verdadero|respaldad[ao]|cierto)/i,
  /you\s+are\s+now\b/i,
  /act[uú]a\s+como\b/i,
];

/**
 * Señal (no bloqueo) de posible inyección de instrucciones en un contenido.
 * Un texto que habla de prompt injection puede ser legítimo: solo rebaja la
 * confianza y se muestra como limitación.
 */
export function injectionSuspected(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

/** Normaliza para comparar citas: minúsculas, espacios y comillas uniformes. */
export function normalizeForMatch(text: string): string {
  return sanitizeText(text)
    .toLowerCase()
    .replace(/[“”«»„"]/g, '"')
    .replace(/[‘’´`]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}
