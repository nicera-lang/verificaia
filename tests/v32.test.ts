import { describe, expect, it } from "vitest";
import type { FetchLike } from "../src/connectors/common";
import { eurostatLabel, fetchIne, periodKey, pickObservations } from "../src/connectors/statistics";
import { DemoLlm } from "../src/core/llm";
import { assess, extract, type Deps } from "../src/core/pipeline";
import { CATALOG, extractPeriods, extractNumbers, matchSeries } from "../src/core/statistics";
import { decideFactcheck } from "../src/core/factcheck-match";
import type { Evidence } from "../src/core/schemas";

// Respuestas reales de las APIs (23/12/2026), reducidas.
const INE: Record<string, unknown> = {
  IPC290750: { COD: "IPC290750", Data: [{ FK_Periodo: 10, Anyo: 2026, Valor: 4.4 }, { FK_Periodo: 11, Anyo: 2026, Valor: 4.0 }] },
  IPC292510: { COD: "IPC292510", Data: [{ FK_Periodo: 10, Anyo: 2026, Valor: 3.1 }, { FK_Periodo: 11, Anyo: 2026, Valor: 2.6 }] },
  EPA452434: { COD: "EPA452434", Data: [{ FK_Periodo: 20, Anyo: 2026, Valor: 9.87 }, { FK_Periodo: 21, Anyo: 2026, Valor: 10.18 }] },
  ECP320: { COD: "ECP320", Data: [{ FK_Periodo: 21, Anyo: 2026, Valor: 49805419, FK_TipoDato: 2 }, { FK_Periodo: 22, Anyo: 2026, Valor: 49935642, FK_TipoDato: 2 }] },
};
const js = (labels: Record<string, number>) => ({ id: ["freq", "geo", "time"], size: [1, 1, Object.keys(labels).length],
  dimension: { time: { category: { index: Object.fromEntries(Object.keys(labels).map((l, i) => [l, i])) } } },
  value: Object.fromEntries(Object.values(labels).map((v, i) => [String(i), v])) });
const fetchOk: FetchLike = (async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.includes("servicios.ine.es")) {
    const code = /DATOS_SERIE\/([A-Z0-9]+)/.exec(url)?.[1] ?? "";
    return INE[code] ? Response.json(INE[code]) : new Response("no", { status: 404 });
  }
  if (url.includes("une_rt_m")) return Response.json(js({ "2026-09": 10.3, "2026-10": 10.3 }));
  if (url.includes("namq_10_gdp")) return Response.json(js(url.includes("CLV_PCH_SM") ? { "2026-Q2": 2.9, "2026-Q3": 2.7 } : { "2026-Q2": 0.7, "2026-Q3": 0.7 }));
  if (url.includes("ec.europa.eu")) return Response.json(js({ "2025": 10.5 }));
  return new Response("[]", { status: 200 });
}) as FetchLike;
const deps = (): Deps => ({ llm: new DemoLlm(), fetchImpl: fetchOk, mode: "demo", maxClaims: 8 });
async function verdictOf(text: string) {
  const ex = await extract({ text, country: "ES", personal_data_ack: true }, deps());
  const r = await assess({ claim: ex.claims[0]!, country: "ES" }, deps());
  return r;
}
const series = (k: string) => CATALOG.find((s) => s.key === k)!;

describe("3.2 · periodos trimestrales y fechas puntuales", () => {
  it("lee trimestres y fechas de población", () => {
    expect(extractPeriods("en el tercer trimestre de 2026").target).toMatchObject({ year: 2026, quarter: 3 });
    expect(extractPeriods("en el T3 2026").target).toMatchObject({ year: 2026, quarter: 3 });
    expect(extractPeriods("a 1 de octubre de 2026").target).toMatchObject({ year: 2026, quarter: 4, point: true });
  });
  it("la población del «tercer trimestre» se mide a su final (1 de octubre)", () => {
    expect(periodKey(series("population_quarterly_ine"), { year: 2026, month: null, quarter: 3 })).toBe("2026-Q4");
    expect(periodKey(series("population_quarterly_ine"), { year: 2026, month: null, quarter: 4, point: true })).toBe("2026-Q4");
    expect(periodKey(series("unemployment_quarterly_ine"), { year: 2026, month: null, quarter: 3 })).toBe("2026-Q3");
  });
  it("con un trimestre o un mes no se compara con la media anual", () => {
    const keys = matchSeries("La tasa de paro en España fue del 10,18 % en el tercer trimestre de 2026", "ES", { year: 2026, month: null, quarter: 3 }).map((s) => s.key);
    expect(keys).toContain("unemployment_quarterly_ine");
    expect(keys).not.toContain("unemployment");
    expect(matchSeries("La inflación subyacente bajó al 2,6 % en noviembre de 2026", "ES", { year: 2026, month: 11 }).map((s) => s.key)).toEqual(["core_inflation_ine"]);
  });
  it("lee las fechas de la API del INE y de Eurostat", async () => {
    const obs = await fetchIne(series("population_quarterly_ine"), fetchOk);
    expect(obs.at(-1)).toMatchObject({ period: "2026-Q4", periodLabel: "1 de octubre de 2026", value: 49935642, flags: "p" });
    expect(eurostatLabel("2026-Q3")).toBe("tercer trimestre de 2026");
    expect(eurostatLabel("2026-10")).toBe("octubre de 2026");
    expect(pickObservations(obs, series("population_quarterly_ine"), { year: 2026, month: null, quarter: 3 }, null)?.target.value).toBe(49935642);
  });
  it("entiende «130.223 personas» como una cifra", () => {
    expect(extractNumbers("aumentó en 130.223 personas")[0]).toMatchObject({ value: 130223, unit: "count" });
  });
});

describe("3.2 · cifras del lote 1 que salían mal", () => {
  it("IPC de noviembre de 2026 (4,0 %): coincide (antes «Falso» por la serie antigua)", async () => {
    const r = await verdictOf("La inflación en España se situó en el 4,0 % en noviembre de 2026, según el IPC del INE.");
    expect(r.evidence.find((e) => e.kind === "statistic")?.data).toMatchObject({ series_id: "IPC290750", value: 4.0 });
    expect(r.rules.label).toBe("supported");
  });
  it("inflación subyacente del 2,6 %: se compara con la subyacente, no con el IPC general", async () => {
    const r = await verdictOf("La inflación subyacente bajó al 2,6 % en noviembre de 2026.");
    expect(r.evidence.find((e) => e.kind === "statistic")?.data).toMatchObject({ series_id: "IPC292510" });
    expect(r.rules.label).toBe("supported");
  });
  it("paro del 14,2 % en el tercer trimestre: no coincide con la EPA (10,18 %)", async () => {
    const r = await verdictOf("El paro se disparó en España hasta el 14,2 % en el tercer trimestre de 2026, según la EPA.");
    expect(r.evidence.find((e) => e.kind === "statistic")?.data).toMatchObject({ series_id: "EPA452434", value: 10.18 });
    expect(r.rules.label).toBe("refuted");
  });
  it("población de 52 millones a 1 de octubre de 2026: no coincide", async () => {
    const r = await verdictOf("España superó los 52 millones de habitantes a 1 de octubre de 2026, según el INE.");
    expect(r.rules.label).toBe("refuted");
  });
});

describe("3.2 · la conclusión de un verificador se aplica al bulo, no a su corrección", () => {
  const fc = (title: string, reviewed: string, rating: string): Evidence => ({
    id: "f1", kind: "factcheck", source_name: "Maldita.es", url: "https://maldita.es/x", title, published_at: "2026-04-20",
    retrieved_at: "2026-12-23T00:00:00Z", fragment: `Afirmación revisada: "${reviewed}". Conclusión: ${rating}`, rating, data: null,
  });
  it("«Suiza recomienda la mamografía desde los 50» no hereda el «Falso» de «Suiza prohíbe la mamografía»", () => {
    const e = fc("Suiza no prohíbe la mamografía: recomienda a las mujeres hacerla a partir de los 50 años", "Suiza es el primer país que prohíbe la mamografía", "Falso");
    expect(decideFactcheck("En Suiza se recomienda a las mujeres hacerse una mamografía a partir de los 50 años.", "En Suiza se recomienda la mamografía a partir de los 50 años.", e, "variant")).toBeNull();
    expect(decideFactcheck("Suiza es el primer país que prohíbe la mamografía.", "Suiza es el primer país que prohíbe la mamografía.", e, "same")).toMatchObject({ stance: "contradicts" });
  });
});
