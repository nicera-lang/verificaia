/**
 * Comprobador estadístico: compara con código (no con un modelo) las cifras
 * de una afirmación con series oficiales de Eurostat y del INE.
 *
 * Distingue cuatro tipos de afirmación numérica, porque confundirlos produce
 * falsos desmentidos:
 *   - nivel:      "el paro está en el 10,5 %", "bajó AL 10 %"
 *   - variación:  "el paro bajó UN 2 %", "bajó 2 puntos", "la población creció un 1 %"
 *   - tendencia:  "el paro ha bajado", "la deuda subió entre 2020 y 2024"
 *   - proporción: "se duplicó", "se triplicó"
 *
 * Series comprobadas en las APIs oficiales (10/12/2026):
 *  Eurostat une_rt_a, prc_hicp_aind, demo_pjan, nama_10_gdp, gov_10dd_edpt1 (GD y B9),
 *  edat_lfse_14, edat_lfse_03, ilc_li02; INE IPC251856.
 *  Añadidas el 18/12/2026, comprobadas en la API de Eurostat: prc_hpi_a (ES 2025: 12,7 %),
 *  migr_pop1ctz FOR_STLS (ES 2025: 6.911.971).
 */

export type Unit = "percent" | "count";

export interface SeriesDef {
  key: string;
  indicator: string;
  provider: "Eurostat" | "INE";
  /** Para Eurostat: código del conjunto de datos. Para INE: código de serie. */
  dataset: string;
  /** Filtros fijos de Eurostat (sin geo ni time). */
  filters: Record<string, string>;
  unit: Unit;
  /** "level": el valor es un nivel (tasa de paro). "rate": el valor ya es una variación (IPC, crecimiento del PIB). */
  measure: "level" | "rate";
  frequency: "annual" | "monthly";
  /** Grupos de palabras: basta con que aparezcan todas las de un grupo. */
  keywords: string[][];
  exclude?: string[];
  geos: string[];
  label: string;
  /** Cambio de signo para mostrar el dato como lo dice la gente (déficit positivo). */
  negate?: boolean;
  note?: string;
}

const EU_GEOS = ["ES", "EU27_2020", "EA20", "FR", "DE", "IT", "PT"];
const EU_GEOS_NO_EA = ["ES", "EU27_2020", "FR", "DE", "IT", "PT"];

export const CATALOG: SeriesDef[] = [
  {
    key: "youth_unemployment", indicator: "Tasa de paro de 15 a 24 años", provider: "Eurostat", dataset: "une_rt_a",
    filters: { age: "Y15-24", sex: "T", unit: "PC_ACT" }, unit: "percent", measure: "level", frequency: "annual",
    keywords: [["paro", "juvenil"], ["desempleo", "juvenil"], ["paro", "jóvenes"], ["desempleo", "jóvenes"], ["paro", "menores de 25"]],
    geos: EU_GEOS, label: "Eurostat, Unemployment by sex and age – annual data (une_rt_a), 15 a 24 años",
  },
  {
    key: "unemployment", indicator: "Tasa de paro de 15 a 74 años", provider: "Eurostat", dataset: "une_rt_a",
    filters: { age: "Y15-74", sex: "T", unit: "PC_ACT" }, unit: "percent", measure: "level", frequency: "annual",
    keywords: [["paro"], ["desempleo"]], exclude: ["juvenil", "jóvenes", "menores de 25", "registrado", "parados registrados"],
    geos: EU_GEOS, label: "Eurostat, Unemployment by sex and age – annual data (une_rt_a), 15 a 74 años",
    note: "Tasa de paro de la encuesta de población activa armonizada; no es el paro registrado en las oficinas de empleo.",
  },
  {
    key: "inflation_monthly_ine", indicator: "IPC, variación anual (mensual)", provider: "INE", dataset: "IPC251856",
    filters: {}, unit: "percent", measure: "rate", frequency: "monthly",
    keywords: [["ipc"], ["inflación"], ["precios", "subieron"], ["subida de precios"]],
    geos: ["ES"], label: "INE, IPC. Nacional. Índice general. Variación anual (IPC251856)",
  },
  {
    key: "inflation_annual", indicator: "Inflación IPCA, media anual", provider: "Eurostat", dataset: "prc_hicp_aind",
    filters: { coicop: "CP00", unit: "RCH_A_AVG" }, unit: "percent", measure: "rate", frequency: "annual",
    keywords: [["inflación"], ["ipca"], ["ipc"], ["precios", "subieron"]],
    geos: EU_GEOS, label: "Eurostat, HICP – annual average rate of change (prc_hicp_aind)",
  },
  {
    key: "population", indicator: "Población a 1 de enero", provider: "Eurostat", dataset: "demo_pjan",
    filters: { age: "TOTAL", sex: "T" }, unit: "count", measure: "level", frequency: "annual",
    keywords: [["población"], ["habitantes"]], exclude: ["población activa", "pobreza", "extranjer", "inmigrant"],
    geos: EU_GEOS_NO_EA, label: "Eurostat, Population on 1 January by age and sex (demo_pjan)",
  },
  {
    key: "gdp_growth", indicator: "Crecimiento real del PIB", provider: "Eurostat", dataset: "nama_10_gdp",
    filters: { unit: "CLV_PCH_PRE", na_item: "B1GQ" }, unit: "percent", measure: "rate", frequency: "annual",
    keywords: [["pib", "creció"], ["pib", "crecimiento"], ["economía", "creció"], ["pib", "cayó"], ["pib", "crece"]],
    exclude: ["deuda", "déficit"],
    geos: EU_GEOS, label: "Eurostat, GDP and main components (nama_10_gdp), variación real",
  },
  {
    key: "public_debt", indicator: "Deuda pública (% del PIB)", provider: "Eurostat", dataset: "gov_10dd_edpt1",
    filters: { unit: "PC_GDP", sector: "S13", na_item: "GD" }, unit: "percent", measure: "level", frequency: "annual",
    keywords: [["deuda", "pública"], ["deuda", "pib"], ["deuda", "estado"]],
    geos: EU_GEOS, label: "Eurostat, Government deficit/surplus, debt (gov_10dd_edpt1), deuda bruta consolidada",
  },
  {
    key: "public_deficit", indicator: "Déficit público (% del PIB)", provider: "Eurostat", dataset: "gov_10dd_edpt1",
    filters: { unit: "PC_GDP", sector: "S13", na_item: "B9" }, unit: "percent", measure: "level", frequency: "annual",
    keywords: [["déficit"]], exclude: ["déficit comercial", "déficit de"],
    geos: EU_GEOS, label: "Eurostat, Government deficit/surplus, debt (gov_10dd_edpt1), capacidad/necesidad de financiación",
    negate: true, note: "Eurostat publica el déficit con signo negativo; aquí se muestra en positivo, como se suele decir.",
  },
  {
    key: "early_leavers", indicator: "Abandono temprano de la educación y la formación (18–24 años)", provider: "Eurostat", dataset: "edat_lfse_14",
    filters: { sex: "T", age: "Y18-24", unit: "PC", wstatus: "POP" }, unit: "percent", measure: "level", frequency: "annual",
    keywords: [["abandono", "escolar"], ["abandono", "temprano"], ["abandono", "educativo"]],
    geos: EU_GEOS, label: "Eurostat, Early leavers from education and training (edat_lfse_14)",
  },
  {
    key: "tertiary_25_34", indicator: "Población de 25 a 34 años con estudios superiores", provider: "Eurostat", dataset: "edat_lfse_03",
    filters: { sex: "T", age: "Y25-34", isced11: "ED5-8", unit: "PC" }, unit: "percent", measure: "level", frequency: "annual",
    keywords: [["estudios superiores"], ["educación superior"], ["titulación universitaria"], ["educación terciaria"], ["jóvenes", "universitarios"]],
    geos: EU_GEOS, label: "Eurostat, Population by educational attainment level (edat_lfse_03), ISCED 5–8",
  },
  {
    key: "poverty_risk", indicator: "Tasa de riesgo de pobreza (umbral 60 % de la mediana)", provider: "Eurostat", dataset: "ilc_li02",
    filters: { statinfo: "MED_EI", rskpovth: "B_60", unit: "PC", sex: "T", age: "TOTAL" }, unit: "percent", measure: "level", frequency: "annual",
    keywords: [["riesgo de pobreza"], ["pobreza"], ["pobres"]], exclude: ["pobreza energética", "pobreza infantil", "exclusión"],
    geos: EU_GEOS, label: "Eurostat, At-risk-of-poverty rate (ilc_li02), 60 % de la mediana",
    note: "Encuesta de condiciones de vida: los ingresos se refieren al año anterior al de la encuesta.",
  },
  {
    key: "house_prices", indicator: "Precio de la vivienda, variación anual media", provider: "Eurostat", dataset: "prc_hpi_a",
    filters: { purchase: "TOTAL", unit: "RCH_A_AVG" }, unit: "percent", measure: "rate", frequency: "annual",
    keywords: [["precio", "vivienda"], ["precios", "vivienda"], ["vivienda", "encareci"], ["pisos", "precio"], ["precio", "casas"]],
    exclude: ["alquiler"],
    geos: EU_GEOS_NO_EA, label: "Eurostat, House price index – annual data (prc_hpi_a), tasa de variación anual media",
    note: "Índice de precios de vivienda comprada por hogares (nueva y usada). No mide el precio del alquiler.",
  },
  {
    key: "foreign_population", indicator: "Población con nacionalidad extranjera a 1 de enero", provider: "Eurostat", dataset: "migr_pop1ctz",
    filters: { citizen: "FOR_STLS", age: "TOTAL", unit: "NR", sex: "T" }, unit: "count", measure: "level", frequency: "annual",
    keywords: [["extranjeros"], ["población", "extranjera"], ["inmigrantes"]],
    exclude: ["irregular", "ilegales", "pateras", "nacidos en el extranjero"],
    geos: EU_GEOS_NO_EA, label: "Eurostat, Population on 1 January by age group, sex and citizenship (migr_pop1ctz), nacionalidad extranjera",
    note: "Cuenta a residentes con nacionalidad extranjera (o apátridas). No incluye a personas nacidas fuera que ya tienen la nacionalidad española ni mide la inmigración irregular.",
  },
];

const GEO_WORDS: [RegExp, string][] = [
  [/\b(unión europea|la ue|en la ue|ue-27|ue27)\b/i, "EU27_2020"],
  [/\b(zona euro|eurozona)\b/i, "EA20"],
  [/\bfrancia\b/i, "FR"],
  [/\balemania\b/i, "DE"],
  [/\bitalia\b/i, "IT"],
  [/\bportugal\b/i, "PT"],
  [/\bespaña\b/i, "ES"],
];

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

export interface ParsedNumber {
  value: number;
  unit: Unit;
  raw: string;
  index: number;
}

/** Convierte "20,5", "3.000.000" o "1.5" en número, al estilo español. */
export function parseSpanishNumber(raw: string): number | null {
  let s = raw.trim();
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+,\d+$/.test(s)) s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Extrae cifras con unidad de una afirmación. Ignora años sueltos. */
export function extractNumbers(text: string): Omit<ParsedNumber, "index">[] {
  return extractNumbersWithIndex(text).map(({ index: _i, ...rest }) => rest);
}

function extractNumbersWithIndex(text: string): ParsedNumber[] {
  const out: ParsedNumber[] = [];
  const t = text.replace(/ /g, " ");
  const pct = /(-?\d{1,3}(?:[.,]\d+)?)\s*(%|por\s*ciento|puntos?\s+porcentuales|puntos)/gi;
  let m: RegExpExecArray | null;
  while ((m = pct.exec(t)) !== null) {
    const v = parseSpanishNumber((m[1] ?? "").replace("-", ""));
    if (v !== null) out.push({ value: m[1]?.startsWith("-") ? -v : v, unit: "percent", raw: m[0], index: m.index });
  }
  const big = /(\d{1,3}(?:[.,]\d+)?)\s*(mil millones|millones|millón)(?![\p{L}])/giu;
  while ((m = big.exec(t)) !== null) {
    const v = parseSpanishNumber(m[1] ?? "");
    const factor = (m[2] ?? "").toLowerCase() === "mil millones" ? 1e9 : 1e6;
    if (v !== null) out.push({ value: v * factor, unit: "count", raw: m[0], index: m.index });
  }
  const plain = /\b(\d{1,3}(?:\.\d{3}){2,})\b/g; // 48.619.695
  while ((m = plain.exec(t)) !== null) {
    const v = parseSpanishNumber(m[1] ?? "");
    if (v !== null) out.push({ value: v, unit: "count", raw: m[0], index: m.index });
  }
  return out.sort((a, b) => a.index - b.index);
}

export interface Period {
  year: number;
  month: number | null;
}

/** Busca un año (y opcionalmente un mes) en la afirmación. */
export function extractPeriod(text: string): Period | null {
  return extractPeriods(text).target;
}

export interface Periods {
  target: Period | null;
  base: Period | null;
  /** "desde 2020" sin año final: el destino es el último dato disponible. */
  sinceOnly: boolean;
}

export function extractPeriods(text: string): Periods {
  const lower = text.toLowerCase();
  const between = /\b(?:entre|de)\s+((?:19|20)\d{2})\s+(?:y|a|hasta)\s+((?:19|20)\d{2})\b/.exec(lower);
  if (between) return { base: { year: Number(between[1]), month: null }, target: { year: Number(between[2]), month: null }, sinceOnly: false };
  const versus = /\b(?:respecto (?:a|de)l?|frente a|comparad[oa] con|que en)\s+((?:19|20)\d{2})\b/.exec(lower);
  for (let i = 0; i < MONTHS.length; i++) {
    const re = new RegExp(`\\b${MONTHS[i]}\\s+(?:de\\s+)?((?:19|20)\\d{2})\\b`);
    const mm = re.exec(lower);
    if (mm) return { target: { year: Number(mm[1]), month: i + 1 }, base: null, sinceOnly: false };
  }
  const since = /\bdesde\s+(?:el\s+(?:año\s+)?)?((?:19|20)\d{2})\b/.exec(lower);
  const years = [...lower.matchAll(/\b((?:19|20)\d{2})\b/g)].map((m) => Number(m[1]));
  if (since) {
    const others = years.filter((y) => y !== Number(since[1]));
    return {
      base: { year: Number(since[1]), month: null },
      target: others.length ? { year: others[others.length - 1]!, month: null } : null,
      sinceOnly: others.length === 0,
    };
  }
  if (versus) {
    const others = years.filter((y) => y !== Number(versus[1]));
    return { base: { year: Number(versus[1]), month: null }, target: others.length ? { year: others[0]!, month: null } : null, sinceOnly: false };
  }
  return { target: years.length ? { year: years[0]!, month: null } : null, base: null, sinceOnly: false };
}

export function detectGeo(text: string, fallback: string): string {
  for (const [re, code] of GEO_WORDS) if (re.test(text)) return code;
  return fallback;
}

/* ------------------------------------------------------------------ */
/* Interpretación de la afirmación numérica                            */
/* ------------------------------------------------------------------ */

// \b de JavaScript no reconoce letras con tilde ("bajó"): se usan límites Unicode.
const W = "[\\p{L}\\p{N}]";
const word = (body: string) => new RegExp(`(?<!${W})(${body})(?!${W})`, "iu");
const UP = word("sub(?:i[óo]|e|en|ieron|ido)|aument\\p{L}*|crec\\p{L}*|increment\\p{L}*|dispar\\p{L}*|se elev\\p{L}*|repunt\\p{L}*");
const GT = word("super[óo]|supera|superaba|superan|superaron|rebas[óo]|rebasa|sobrepas[óo]|sobrepasa|m[áa]s de|m[áa]s del|por encima de(?:l)?|mayor (?:que|del?)");
const LT = word("menos de(?:l)?|por debajo de(?:l)?|no lleg[óo] a(?:l)?|no llega a(?:l)?|inferior a(?:l)?|no alcanz[óo](?: el| la)?");
const DOWN = word("baj(?:[óo]|a|an|aron|ado|ando)|ca(?:y[óo]|e|en|ído|yeron)|descend\\p{L}*|disminu\\p{L}*|reduj\\p{L}*|reduc\\p{L}*|desplom\\p{L}*|recort\\p{L}*|retroced\\p{L}*");
const RATIO = word("duplic\\p{L}*|triplic\\p{L}*|cuadruplic\\p{L}*");

export type ClaimMeasure =
  | { kind: "level"; number: ParsedNumber }
  /** «superó el 50 %», «más de 6 millones», «menos del 10 %»: un umbral, no una cifra exacta. */
  | { kind: "threshold"; number: ParsedNumber; op: "gt" | "lt" }
  | { kind: "change"; number: ParsedNumber; direction: "up" | "down"; points: boolean }
  | { kind: "direction"; direction: "up" | "down" }
  | { kind: "ratio"; factor: number }
  | { kind: "none"; reason: string };

/**
 * Decide qué afirma la cifra. "Bajó AL 10 %" es un nivel; "bajó UN 2 %" o
 * "bajó 2 puntos" es una variación.
 */
export function interpretClaim(text: string): ClaimMeasure {
  const t = text.replace(/ /g, " ");
  const ratio = RATIO.exec(t);
  if (ratio) {
    const w = (ratio[1] ?? "").toLowerCase();
    return { kind: "ratio", factor: w.startsWith("dupl") ? 2 : w.startsWith("tripl") ? 3 : 4 };
  }
  const nums = extractNumbersWithIndex(t);
  // Umbrales: la cifra es un límite, no el valor exacto.
  for (const [re, op] of [[GT, "gt"], [LT, "lt"]] as const) {
    const m = re.exec(t);
    if (m) {
      const after = nums.find((n) => n.index >= m.index + m[0].length && n.index - (m.index + m[0].length) <= 12);
      if (after) return { kind: "threshold", number: after, op };
    }
  }
  const up = UP.exec(t);
  const down = DOWN.exec(t);
  const verb = up && down ? (up.index < down.index ? up : down) : up ?? down;
  const direction: "up" | "down" | null = verb ? (verb === up ? "up" : "down") : null;

  // "pasó del 12 % al 10 %", "bajó del 12 % al 10 %": se compara el valor final.
  const fromTo = /\bdel?\s+[\d.,]+\s*(?:%|por\s*ciento|millones)?\s+(?:al?|hasta(?:\s+el)?)\s+/i.exec(t);
  if (fromTo) {
    const final = nums.find((n) => n.index >= fromTo.index + fromTo[0].length - 1);
    if (final) return { kind: "level", number: final };
  }
  if (verb && direction) {
    const after = nums.find((n) => n.index > verb.index && n.index - (verb.index + verb[0].length) < 30);
    if (after) {
      const between = t.slice(verb.index + verb[0].length, after.index).toLowerCase().trim();
      const toLevel = /(^|\s)(al|a|hasta|hasta el|hasta un|situ[aá]ndose en|hasta situarse en)$/.test(between);
      if (toLevel) return { kind: "level", number: after };
      return { kind: "change", number: after, direction, points: /punto/i.test(after.raw) };
    }
    if (nums.length === 0) return { kind: "direction", direction };
  }
  if (nums.length === 1) return { kind: "level", number: nums[0]! };
  if (nums.length === 0) return { kind: "none", reason: "La afirmación no contiene una cifra ni una tendencia comprobable." };
  // Varias cifras: si la primera va con una variación y la segunda es el nivel final, se usa el nivel.
  return { kind: "none", reason: "La afirmación contiene varias cifras; no se puede saber cuál comparar sin revisión humana." };
}

/** Indica si una serie puede servir para comprobar esta forma de afirmación. */
export function seriesFits(series: SeriesDef, m: ClaimMeasure): boolean {
  if (m.kind === "none") return false;
  if (m.kind === "level" || m.kind === "threshold") return m.number.unit === series.unit;
  if (m.kind === "change") return series.unit === "count" ? m.number.unit === "percent" : true;
  return true; // tendencia y proporción sirven para cualquier serie
}

/** Elige las series del catálogo que corresponden a la afirmación. */
export function matchSeries(normalizedClaim: string, geo: string, period: Period | null): SeriesDef[] {
  const lower = normalizedClaim.toLowerCase();
  const matches = CATALOG.filter((s) => {
    if (!s.geos.includes(geo)) return false;
    if (s.exclude?.some((w) => lower.includes(w))) return false;
    if (s.frequency === "monthly" && (!period || period.month === null)) return false;
    return s.keywords.some((group) => group.every((w) => lower.includes(w)));
  });
  return matches.sort((a, b) => (a.frequency === "monthly" ? -1 : 0) - (b.frequency === "monthly" ? -1 : 0));
}

/* ------------------------------------------------------------------ */
/* Comparación                                                         */
/* ------------------------------------------------------------------ */

export type StatVerdict = "matches" | "does_not_match" | "not_comparable";

export interface StatComparison {
  verdict: StatVerdict;
  kind: ClaimMeasure["kind"];
  claimed: Omit<ParsedNumber, "index"> | null;
  official: number | null;
  base_official: number | null;
  difference: number | null;
  tolerance: number | null;
  explanation: string;
}

/** Tolerancias: ±0,5 puntos en porcentajes, ±2 % relativo en recuentos. */
export const PERCENT_TOLERANCE_PP = 0.5;
export const COUNT_TOLERANCE_REL = 0.02;
/** Variaciones menores que esto se consideran estabilidad, no subida ni bajada. */
export const FLAT_PP = 0.1;
export const FLAT_REL = 0.001;
export const RATIO_TOLERANCE = 0.1;

const num = (n: number, d = 1) => n.toLocaleString("es-ES", { maximumFractionDigits: d });
export const fmt = (n: number, unit: Unit) => (unit === "percent" ? `${num(n)} %` : num(n, 0));

export interface Obs {
  value: number;
  label: string;
}

/** Comparación de un nivel (mantiene la interfaz de la versión 0.1). */
export function compareWithOfficial(claimText: string, official: number, unit: Unit, periodLabel: string): StatComparison {
  const nums = extractNumbersWithIndex(claimText).filter((n) => n.unit === unit);
  if (nums.length !== 1) {
    return {
      verdict: "not_comparable", kind: "level", claimed: null, official, base_official: null, difference: null, tolerance: null,
      explanation: nums.length === 0
        ? `La afirmación no contiene una cifra comparable con el dato oficial (${fmt(official, unit)} en ${periodLabel}).`
        : "La afirmación contiene varias cifras del mismo tipo; no se puede saber cuál comparar sin revisión humana.",
    };
  }
  return compareLevel(nums[0]!, { value: official, label: periodLabel }, unit);
}

function compareLevel(claimed: ParsedNumber, target: Obs, unit: Unit): StatComparison {
  const diff = claimed.value - target.value;
  const tolerance = unit === "percent" ? PERCENT_TOLERANCE_PP : Math.abs(target.value) * COUNT_TOLERANCE_REL;
  const ok = Math.abs(diff) <= tolerance;
  const { index: _i, ...c } = claimed;
  return {
    verdict: ok ? "matches" : "does_not_match", kind: "level", claimed: c, official: target.value, base_official: null,
    difference: diff, tolerance,
    explanation: ok
      ? `La cifra afirmada (${claimed.raw}) coincide con el dato oficial de ${target.label} (${fmt(target.value, unit)}), dentro del margen de redondeo.`
      : `La cifra afirmada (${claimed.raw}) no coincide con el dato oficial de ${target.label} (${fmt(target.value, unit)}); diferencia de ${fmt(Math.abs(diff), unit)}.`,
  };
}

const dirWord = (d: "up" | "down") => (d === "up" ? "subida" : "bajada");

/**
 * Evalúa la afirmación contra la serie. `target` es el periodo afirmado (o el
 * último dato) y `base` el periodo de comparación (el anterior si no se indica).
 */
export function evaluateStatClaim(m: ClaimMeasure, series: SeriesDef, target: Obs, base: Obs | null): StatComparison {
  const unit = series.unit;
  const empty = { claimed: null, official: target.value, base_official: base?.value ?? null, difference: null, tolerance: null };
  if (m.kind === "none") return { verdict: "not_comparable", kind: "none", ...empty, explanation: m.reason };

  if (m.kind === "threshold") {
    const ok = m.op === "gt" ? target.value > m.number.value : target.value < m.number.value;
    const { index: _i, ...c } = m.number;
    return {
      verdict: ok ? "matches" : "does_not_match", kind: "threshold", claimed: c, official: target.value, base_official: null,
      difference: target.value - m.number.value, tolerance: 0,
      explanation: `${ok ? "Correcto" : "No es correcto"}: el dato oficial de ${target.label} es ${fmt(target.value, unit)}, ${target.value > m.number.value ? "por encima" : target.value < m.number.value ? "por debajo" : "igual"} de ${m.number.raw}.`,
    };
  }

  if (m.kind === "level") {
    // En series que ya son variaciones (IPC, PIB), "subió un 3 %" es el propio nivel de la tasa.
    return compareLevel(m.number, target, unit);
  }

  if (m.kind === "change" && series.measure === "rate" && !m.points) {
    // "El PIB creció un 2,6 %": la cifra es la tasa publicada.
    return compareLevel(m.number, target, unit);
  }

  if (!base) {
    return {
      verdict: "not_comparable", kind: m.kind, ...empty,
      explanation: "No hay un periodo anterior con dato oficial para calcular la variación.",
    };
  }

  const delta = target.value - base.value;
  const rel = base.value !== 0 ? (delta / Math.abs(base.value)) * 100 : NaN;
  const actual: "up" | "down" | "flat" =
    unit === "percent" ? (Math.abs(delta) < FLAT_PP ? "flat" : delta > 0 ? "up" : "down")
      : Math.abs(rel) < FLAT_REL * 100 ? "flat" : delta > 0 ? "up" : "down";
  const facts = `${fmt(base.value, unit)} en ${base.label} y ${fmt(target.value, unit)} en ${target.label}`;
  const withBase = { ...empty, base_official: base.value };

  if (m.kind === "ratio") {
    const ratio = base.value !== 0 ? target.value / base.value : NaN;
    const ok = Math.abs(ratio - m.factor) <= m.factor * RATIO_TOLERANCE;
    return {
      verdict: ok ? "matches" : "does_not_match", kind: "ratio", ...withBase, difference: ratio, tolerance: m.factor * RATIO_TOLERANCE,
      explanation: ok
        ? `Los datos oficiales confirman que se multiplicó por ${m.factor}: ${facts}.`
        : `Los datos oficiales no muestran que se multiplicara por ${m.factor}: ${facts} (×${num(ratio, 2)}).`,
    };
  }

  if (actual === "flat") {
    return {
      verdict: "not_comparable", kind: m.kind, ...withBase, difference: delta,
      explanation: `El dato oficial apenas cambió (${facts}); no se puede hablar de ${dirWord(m.direction)} ni de lo contrario.`,
    };
  }

  if (m.direction !== actual) {
    return {
      verdict: "does_not_match", kind: m.kind, ...withBase, difference: delta,
      explanation: `La afirmación habla de ${dirWord(m.direction)}, pero los datos oficiales muestran una ${dirWord(actual)}: ${facts}.`,
    };
  }

  if (m.kind === "direction") {
    return {
      verdict: "matches", kind: "direction", ...withBase, difference: delta,
      explanation: `Los datos oficiales confirman la ${dirWord(actual)}: ${facts}.`,
    };
  }

  // Variación con cifra. En porcentaje, "bajó un 2 %" puede significar 2 puntos
  // o un 2 % relativo: se calculan ambas lecturas y solo hay veredicto si coinciden.
  const claimed = Math.abs(m.number.value);
  const ppDiff = Math.abs(Math.abs(delta) - claimed);
  const relDiff = Math.abs(Math.abs(rel) - claimed);
  const { index: _i, ...c } = m.number;
  const okPp = unit === "percent" && ppDiff <= PERCENT_TOLERANCE_PP;
  const okRel = relDiff <= PERCENT_TOLERANCE_PP;
  const changeFacts = `${facts}: ${unit === "percent" ? `${num(Math.abs(delta))} puntos, ` : ""}un ${num(Math.abs(rel))} % en términos relativos`;
  let verdict: StatVerdict;
  if (m.points) verdict = okPp ? "matches" : "does_not_match";
  else if (unit === "count") verdict = okRel ? "matches" : "does_not_match";
  else verdict = okPp && okRel ? "matches" : !okPp && !okRel ? "does_not_match" : "not_comparable";
  return {
    verdict, kind: "change", claimed: c, official: target.value, base_official: base.value,
    difference: m.points || unit === "count" ? delta : rel, tolerance: PERCENT_TOLERANCE_PP,
    explanation:
      verdict === "matches" ? `La variación afirmada (${m.number.raw}) coincide con los datos oficiales (${changeFacts}).`
        : verdict === "does_not_match" ? `La variación afirmada (${m.number.raw}) no coincide con los datos oficiales (${changeFacts}).`
          : `«${m.number.raw}» puede leerse como puntos o como porcentaje relativo, y solo una lectura coincide (${changeFacts}). Requiere revisión humana.`,
  };
}
