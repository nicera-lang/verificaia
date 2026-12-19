/**
 * Motor 1 · comprobaciones lógicas y matemáticas deterministas (sin IA):
 * fechas imposibles, porcentajes de un total por encima del 100 %, sumas de
 * partes que superan el todo y fechas pasadas que todavía no han llegado.
 * Señalan anomalías; nunca deciden por sí solas que algo es falso, porque
 * puede tratarse de una errata.
 */

export interface LogicIssue {
  kind: "impossible_date" | "percent_over_100" | "parts_exceed_total" | "future_event_as_past";
  detail: string;
}

const MONTHS: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};
const DAYS_IN = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));

/** Verbos en pasado que indican que algo ya ocurrió. */
const PAST = /\b(fue|fueron|ocurri[óo]|sucedi[óo]|pas[óo]|hubo|se celebr[óo]|muri[óo]|naci[óo]|gan[óo]|perdi[óo]|llovi[óo]|descubri[óo]|anunci[óo]|aprob[óo]|registr[óo])(?=[\s.,;:!?]|$)/i;

export function logicChecks(text: string, referenceDate?: string | null): LogicIssue[] {
  const issues: LogicIssue[] = [];
  const low = text.toLowerCase();

  // 1. Fechas imposibles («30 de febrero», «31 de abril»).
  for (const m of low.matchAll(/\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+de\s+(\d{4}))?/g)) {
    const d = Number(m[1]);
    const mo = MONTHS[m[2]!]!;
    const y = m[3] ? Number(m[3]) : null;
    const max = mo === 2 && y !== null && !isLeap(y) ? 28 : DAYS_IN[mo]!;
    if (d < 1 || d > max) issues.push({ kind: "impossible_date", detail: `La fecha «${m[0]}» no existe en el calendario.` });
  }

  // 2. Porcentajes de un total por encima del 100 % («el 120 % de los vecinos»).
  for (const m of low.matchAll(/\b(\d{1,4}(?:[.,]\d+)?)\s*(?:%|por\s*ciento)\s+de\s+(?:los|las|la|el|todos|todas)\b/g)) {
    const v = num(m[1]!);
    const before = low.slice(Math.max(0, m.index! - 25), m.index!);
    // «aumentó un 150 % de los…» puede ser un crecimiento: solo se señala sin verbo de variación cerca.
    if (v > 100 && !/(aument|creci|subi|increment|baj|cay|disminu|redu|más|menos)\w*\s*(un|el)?\s*$/.test(before)) {
      issues.push({ kind: "percent_over_100", detail: `Un porcentaje de un total no puede superar el 100 % («${m[0].trim()}»).` });
    }
  }

  // 3. Partes porcentuales que suman más del 100 % en la misma frase («el 70 % … y el 45 % …» de un mismo total).
  for (const sentence of low.split(/(?<=[.;])\s+/)) {
    const parts = [...sentence.matchAll(/\b(\d{1,3}(?:[.,]\d+)?)\s*%\s+(?:de\s+(?:los|las)\s+\w+\s+)?(?:vot[óo]|votaron|apoy[óo]|apoyaron|eligi[óo]|eligieron|prefiere|prefieren|est[áa]n?\s+a\s+favor|est[áa]n?\s+en\s+contra)(?=[\s.,;]|$)/g)]
      .map((m) => num(m[1]!));
    if (parts.length >= 2) {
      const total = parts.reduce((a, b) => a + b, 0);
      if (total > 100.5) issues.push({ kind: "parts_exceed_total", detail: `Las partes suman ${total.toLocaleString("es-ES")} %, más que el total (100 %).` });
    }
  }

  // 4. Hechos narrados en pasado con una fecha que aún no ha llegado.
  if (referenceDate && PAST.test(text)) {
    const ref = new Date(referenceDate);
    if (!Number.isNaN(ref.getTime())) {
      for (const m of low.matchAll(/\b(?:en|el año|durante)\s+((?:19|20|21)\d{2})\b/g)) {
        const y = Number(m[1]);
        if (y > ref.getFullYear()) {
          issues.push({ kind: "future_event_as_past", detail: `Se narra como pasado algo situado en ${y}, posterior a la fecha de referencia (${ref.getFullYear()}).` });
          break;
        }
      }
    }
  }
  return issues;
}
