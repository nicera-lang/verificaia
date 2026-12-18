/**
 * Respuestas reales de Eurostat y del INE consultadas el 10/12/2026,
 * reducidas a los últimos periodos, para probar sin red.
 */
import type { FetchLike } from "../src/connectors/common";

function jsonStat(dims: string[], times: Record<string, number>, status: Record<string, string> = {}) {
  const labels = Object.keys(times);
  return {
    version: "2.0",
    class: "dataset",
    id: [...dims, "time"],
    size: [...dims.map(() => 1), labels.length],
    dimension: { time: { category: { index: Object.fromEntries(labels.map((l, i) => [l, i])) } } },
    value: Object.fromEntries(labels.map((l, i) => [String(i), times[l]!])),
    status: Object.fromEntries(Object.entries(status).map(([l, s]) => [String(labels.indexOf(l)), s])),
  };
}

export const EUROSTAT_FIXTURES: Record<string, unknown> = {
  "une_rt_a|Y15-24": jsonStat(["freq", "age", "unit", "sex", "geo"], { "2023": 28.7, "2024": 26.5, "2025": 24.9 }, { "2023": "d", "2024": "d", "2025": "d" }),
  "une_rt_a|Y15-74": jsonStat(["freq", "age", "unit", "sex", "geo"], { "2025": 10.5 }, { "2025": "d" }),
  prc_hicp_aind: jsonStat(["freq", "unit", "coicop", "geo"], { "2023": 3.4, "2024": 2.9, "2025": 2.7 }),
  demo_pjan: jsonStat(["freq", "unit", "age", "sex", "geo"], { "2023": 48085361, "2024": 48619695, "2025": 49128297 }),
  nama_10_gdp: jsonStat(["freq", "unit", "na_item", "geo"], { "2023": 2.4, "2024": 3.7, "2025": 2.6 }, { "2024": "p", "2025": "p" }),
  "gov_10dd_edpt1|GD": jsonStat(["freq", "unit", "sector", "na_item", "geo"], { "2023": 105.3, "2024": 101.4, "2025": 100.5 }),
  "gov_10dd_edpt1|B9": jsonStat(["freq", "unit", "sector", "na_item", "geo"], { "2023": -3.3, "2024": -3.2, "2025": -2.4 }),
  edat_lfse_14: jsonStat(["freq", "sex", "wstatus", "age", "unit", "geo"], { "2023": 13.7, "2024": 13.0, "2025": 12.8 }, { "2023": "d", "2024": "d", "2025": "d" }),
  edat_lfse_03: jsonStat(["freq", "sex", "age", "unit", "isced11", "geo"], { "2023": 52.0, "2024": 52.6, "2025": 52.5 }),
  ilc_li02: jsonStat(["freq", "statinfo", "unit", "rskpovth", "sex", "age", "geo"], { "2023": 20.2, "2024": 19.7, "2025": 19.5 }),
};

export const INE_IPC_FIXTURE = {
  COD: "IPC251856",
  Nombre: "Nacional. Índice general. Variación anual. ",
  Data: [
    { Fecha: 1759269600000, FK_TipoDato: 1, FK_Periodo: 10, Anyo: 2025, Valor: 3.1, Secreto: false },
    { Fecha: 1761951600000, FK_TipoDato: 1, FK_Periodo: 11, Anyo: 2025, Valor: 3.0, Secreto: false },
    { Fecha: 1764543600000, FK_TipoDato: 1, FK_Periodo: 12, Anyo: 2025, Valor: 2.9, Secreto: false },
  ],
};

/** fetch simulado que responde como las APIs oficiales. */
export function fakeFetch(opts: { failEurostat?: boolean } = {}): FetchLike & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    if (url.includes("servicios.ine.es")) return Response.json(INE_IPC_FIXTURE);
    if (url.includes("ec.europa.eu/eurostat")) {
      if (opts.failEurostat) return new Response("error", { status: 503 });
      const u = new URL(url);
      const dataset = u.pathname.split("/").pop()!;
      const age = u.searchParams.get("age");
      const item = u.searchParams.get("na_item");
      const body = EUROSTAT_FIXTURES[`${dataset}|${age}`] ?? EUROSTAT_FIXTURES[`${dataset}|${item}`] ?? EUROSTAT_FIXTURES[dataset];
      return body ? Response.json(body) : new Response("not found", { status: 404 });
    }
    return new Response("blocked", { status: 599 });
  }) as FetchLike & { calls: string[] };
  fn.calls = calls;
  return fn;
}
