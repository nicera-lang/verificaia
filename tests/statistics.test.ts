import { describe, expect, it } from "vitest";
import {
  compareWithOfficial,
  detectGeo,
  extractNumbers,
  extractPeriod,
  matchSeries,
  parseSpanishNumber,
} from "../src/core/statistics";

describe("lectura de cifras en español", () => {
  it("convierte formatos españoles", () => {
    expect(parseSpanishNumber("20,5")).toBe(20.5);
    expect(parseSpanishNumber("48.619.695")).toBe(48619695);
    expect(parseSpanishNumber("3")).toBe(3);
  });

  it("extrae porcentajes y millones, no años", () => {
    const n = extractNumbers("En 2024 el paro juvenil fue del 26,5 % y había 48,6 millones de habitantes");
    expect(n).toEqual([
      { value: 26.5, unit: "percent", raw: "26,5 %" },
      { value: 48_600_000, unit: "count", raw: "48,6 millones" },
    ]);
  });

  it("entiende 'por ciento'", () => {
    expect(extractNumbers("subió un 3 por ciento")[0]?.value).toBe(3);
  });
});

describe("periodo y territorio", () => {
  it("detecta mes y año", () => {
    expect(extractPeriod("En noviembre de 2025 el IPC subió")).toEqual({ year: 2025, month: 11 });
    expect(extractPeriod("En 2023 la inflación")).toEqual({ year: 2023, month: null });
    expect(extractPeriod("La inflación es alta")).toBeNull();
  });

  it("detecta territorio con valor por defecto", () => {
    expect(detectGeo("el paro en la zona euro", "ES")).toBe("EA20");
    expect(detectGeo("el paro en Francia", "ES")).toBe("FR");
    expect(detectGeo("el paro", "ES")).toBe("ES");
  });
});

describe("selección de series del catálogo", () => {
  it("paro juvenil no se confunde con paro general", () => {
    const s = matchSeries("el paro juvenil en españa", "ES", { year: 2024, month: null });
    expect(s.map((x) => x.key)).toEqual(["youth_unemployment"]);
  });
  it("IPC mensual del INE solo si hay mes", () => {
    expect(matchSeries("el ipc subió", "ES", { year: 2025, month: 11 })[0]?.key).toBe("inflation_monthly_ine");
    expect(matchSeries("el ipc subió", "ES", { year: 2025, month: null }).map((x) => x.key)).toEqual(["inflation_annual"]);
  });
  it("no hay series para temas no cubiertos", () => {
    expect(matchSeries("el presidente inauguró un hospital", "ES", null)).toEqual([]);
  });
});

describe("comparación con el dato oficial", () => {
  it("coincide dentro de ±0,5 puntos", () => {
    expect(compareWithOfficial("el paro juvenil fue del 26,8 %", 26.5, "percent", "2024").verdict).toBe("matches");
  });
  it("no coincide fuera del margen", () => {
    const c = compareWithOfficial("el paro juvenil fue del 15 %", 26.5, "percent", "2024");
    expect(c.verdict).toBe("does_not_match");
    expect(c.explanation).toContain("no coincide");
  });
  it("recuentos con ±2 %", () => {
    expect(compareWithOfficial("España tiene 49 millones de habitantes", 49_128_297, "count", "2025").verdict).toBe("matches");
    expect(compareWithOfficial("España tiene 40 millones de habitantes", 49_128_297, "count", "2025").verdict).toBe("does_not_match");
  });
  it("varias cifras del mismo tipo: no comparable", () => {
    expect(compareWithOfficial("pasó del 10 % al 12 %", 12, "percent", "2024").verdict).toBe("not_comparable");
  });
});

describe("series añadidas en la 2.0", () => {
  it("precio de la vivienda", () => {
    const keys = matchSeries("El precio de la vivienda subió un 12,7 % en España en 2025", "ES", { year: 2025, month: null }).map((s) => s.key);
    expect(keys).toContain("house_prices");
    expect(matchSeries("El precio del alquiler de vivienda subió un 10 %", "ES", { year: 2025, month: null }).map((s) => s.key)).not.toContain("house_prices");
  });
  it("población extranjera, sin confundirla con la población total", () => {
    const keys = matchSeries("En España hay casi 7 millones de extranjeros en 2025", "ES", { year: 2025, month: null }).map((s) => s.key);
    expect(keys).toEqual(["foreign_population"]);
    const keys2 = matchSeries("La población extranjera en España es de 6,9 millones", "ES", { year: 2025, month: null }).map((s) => s.key);
    expect(keys2).toEqual(["foreign_population"]);
  });
});
