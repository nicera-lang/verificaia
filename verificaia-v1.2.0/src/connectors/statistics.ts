/**
 * Conectores estadísticos: Eurostat (JSON-stat 2.0) e INE (API JSON Tempus3).
 * Ambos son públicos y gratuitos, sin clave.
 */
import type { Evidence } from "../core/schemas";
import type { Period, SeriesDef } from "../core/statistics";
import { ConnectorError, fetchWithTimeout, shortHash, type FetchLike } from "./common";

const EUROSTAT = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data";
const INE = "https://servicios.ine.es/wstempus/js/ES/DATOS_SERIE";

const GEO_NAMES: Record<string, string> = {
  ES: "España",
  EU27_2020: "Unión Europea (27)",
  EA20: "Zona euro (20)",
  FR: "Francia",
  DE: "Alemania",
  IT: "Italia",
  PT: "Portugal",
};

const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export interface Observation {
  period: string;
  periodLabel: string;
  value: number;
  flags: string | null;
  apiUrl: string;
}

interface JsonStat {
  value?: Record<string, number>;
  status?: Record<string, string>;
  size?: number[];
  id?: string[];
  dimension?: { time?: { category?: { index?: Record<string, number> } } };
}

/**
 * Lee una serie de Eurostat. Con los filtros del catálogo todas las
 * dimensiones salvo "time" tienen tamaño 1, así que la posición del valor
 * coincide con el índice temporal.
 */
export async function fetchEurostat(series: SeriesDef, geo: string, fetchImpl: FetchLike): Promise<Observation[]> {
  const url = new URL(`${EUROSTAT}/${series.dataset}`);
  url.searchParams.set("geo", geo);
  for (const [k, v] of Object.entries(series.filters)) url.searchParams.set(k, v);
  url.searchParams.set("lang", "EN");
  const res = await fetchWithTimeout(fetchImpl, url.toString(), 10_000);
  if (!res.ok) throw new ConnectorError("eurostat", `HTTP ${res.status}`);
  const js = (await res.json()) as JsonStat;
  const nonTime = (js.size ?? []).filter((_, i) => js.id?.[i] !== "time");
  if (nonTime.some((n) => n !== 1)) throw new ConnectorError("eurostat", "la consulta devolvió más de una serie");
  const index = js.dimension?.time?.category?.index ?? {};
  const out: Observation[] = [];
  for (const [label, idx] of Object.entries(index)) {
    const v = js.value?.[String(idx)];
    if (typeof v === "number") {
      out.push({ period: label, periodLabel: label, value: v, flags: js.status?.[String(idx)] ?? null, apiUrl: url.toString() });
    }
  }
  return out.sort((a, b) => a.period.localeCompare(b.period));
}

interface IneData {
  Nombre?: string;
  Data?: { Anyo?: number; FK_Periodo?: number; Valor?: number | null; Secreto?: boolean }[];
}

export async function fetchIne(series: SeriesDef, fetchImpl: FetchLike): Promise<Observation[]> {
  const url = `${INE}/${encodeURIComponent(series.dataset)}?nult=60`;
  const res = await fetchWithTimeout(fetchImpl, url, 10_000);
  if (!res.ok) throw new ConnectorError("ine", `HTTP ${res.status}`);
  const js = (await res.json()) as IneData;
  const out: Observation[] = [];
  for (const d of js.Data ?? []) {
    if (typeof d.Valor !== "number" || d.Secreto || !d.Anyo || !d.FK_Periodo) continue;
    const m = d.FK_Periodo;
    if (m < 1 || m > 12) continue;
    out.push({
      period: `${d.Anyo}-${String(m).padStart(2, "0")}`,
      periodLabel: `${MONTH_NAMES[m - 1]} de ${d.Anyo}`,
      value: d.Valor,
      flags: null,
      apiUrl: url,
    });
  }
  return out.sort((a, b) => a.period.localeCompare(b.period));
}

/** Cambia el signo cuando la serie lo pide (déficit publicado como negativo). */
export function applySeriesTransform(obs: Observation[], series: SeriesDef): Observation[] {
  return series.negate ? obs.map((o) => ({ ...o, value: -o.value })) : obs;
}

const periodKey = (series: SeriesDef, p: Period) =>
  series.frequency === "monthly" && p.month ? `${p.year}-${String(p.month).padStart(2, "0")}` : String(p.year);

export interface Picked {
  target: Observation;
  base: Observation | null;
  role: "claimed_period" | "latest";
}

/**
 * Elige el periodo afirmado (o el último dato) y el periodo de comparación
 * (el indicado en la afirmación o, si no, el inmediatamente anterior).
 */
export function pickObservations(obs: Observation[], series: SeriesDef, target: Period | null, base: Period | null): Picked | null {
  if (obs.length === 0) return null;
  let t: Observation | undefined;
  let role: Picked["role"] = "latest";
  if (target) {
    t = obs.find((o) => o.period === periodKey(series, target));
    role = "claimed_period";
  } else {
    t = obs[obs.length - 1];
  }
  if (!t) return null;
  let b: Observation | null = null;
  if (base) b = obs.find((o) => o.period === periodKey(series, base)) ?? null;
  else {
    const i = obs.indexOf(t);
    b = i > 0 ? obs[i - 1]! : null;
  }
  return { target: t, base: b, role };
}

const fmtValue = (series: SeriesDef, v: number) =>
  series.unit === "percent" ? `${v.toLocaleString("es-ES", { maximumFractionDigits: 1 })} %` : v.toLocaleString("es-ES");

export async function observationToEvidence(series: SeriesDef, geo: string, picked: Picked, all: Observation[]): Promise<Evidence> {
  const o = picked.target;
  const geoName = GEO_NAMES[geo] ?? geo;
  const provisional = o.flags && /p/.test(o.flags) ? " (dato provisional)" : "";
  const definition = o.flags && /d/.test(o.flags) ? " (la definición difiere; ver metadatos de la fuente)" : "";
  const baseText = picked.base ? ` En ${picked.base.periodLabel}: ${fmtValue(series, picked.base.value)}.` : "";
  const idx = all.indexOf(o);
  const history = all.slice(Math.max(0, idx - 5), idx + 1).map((x) => ({ period: x.periodLabel, value: x.value }));
  return {
    id: `st_${await shortHash(`${series.key}|${geo}|${o.period}`)}`,
    kind: "statistic",
    source_name: series.provider,
    url: o.apiUrl,
    title: `${series.indicator} – ${geoName}, ${o.periodLabel}`,
    published_at: null,
    retrieved_at: new Date().toISOString(),
    fragment: `${series.indicator} en ${geoName}, ${o.periodLabel}: ${fmtValue(series, o.value)}${provisional}${definition}.${baseText} Fuente: ${series.label}.`,
    rating: null,
    data: {
      provider: series.provider,
      series_id: series.dataset,
      series_label: series.label,
      indicator: series.indicator,
      unit: series.unit,
      geo,
      period: o.period,
      value: o.value,
      flags: o.flags,
      base_period: picked.base?.period ?? null,
      base_value: picked.base?.value ?? null,
      history,
      note: series.note ?? null,
    },
  };
}
