import { describe, expect, it } from "vitest";
import { CATALOG, evaluateStatClaim, extractPeriods, interpretClaim, type ClaimMeasure } from "../src/core/statistics";
import { assess, extract, type Deps } from "../src/core/pipeline";
import { DemoLlm } from "../src/core/llm";
import { fakeFetch } from "./fixtures";

const youth = CATALOG.find((s) => s.key === "youth_unemployment")!;
const population = CATALOG.find((s) => s.key === "population")!;
const gdp = CATALOG.find((s) => s.key === "gdp_growth")!;
const y23 = { value: 28.7, label: "2023" };
const y25 = { value: 24.9, label: "2025" };

describe("interpretación: nivel, variación, tendencia, proporción", () => {
  const kind = (t: string) => interpretClaim(t).kind;
  it("«bajó al 10 %» es un nivel; «bajó un 2 %» es una variación", () => {
    expect(kind("el paro bajó al 10 %")).toBe("level");
    expect(kind("el paro bajó hasta el 10 %")).toBe("level");
    expect(kind("el paro bajó un 2 %")).toBe("change");
    const m = interpretClaim("el paro bajó 2 puntos") as Extract<ClaimMeasure, { kind: "change" }>;
    expect(m.kind).toBe("change");
    expect(m.points).toBe(true);
  });
  it("tendencia sin cifra y proporciones", () => {
    expect(interpretClaim("el paro juvenil ha bajado")).toEqual({ kind: "direction", direction: "down" });
    expect(interpretClaim("la deuda se disparó")).toEqual({ kind: "direction", direction: "up" });
    expect(interpretClaim("la población se duplicó")).toEqual({ kind: "ratio", factor: 2 });
  });
  it("«del 28,7 % al 24,9 %» se compara con el valor final", () => {
    const m = interpretClaim("el paro juvenil pasó del 28,7 % al 24,9 %");
    expect(m.kind).toBe("level");
    expect(m.kind === "level" && m.number.value).toBe(24.9);
  });
  it("«bajo» como preposición no es una bajada", () => {
    expect(kind("bajo este Gobierno el paro fue del 10 %")).toBe("level");
  });
});

describe("periodos", () => {
  it("entre, desde y respecto a", () => {
    expect(extractPeriods("entre 2023 y 2025")).toMatchObject({ base: { year: 2023 }, target: { year: 2025 } });
    expect(extractPeriods("desde 2023")).toMatchObject({ base: { year: 2023 }, target: null, sinceOnly: true });
    expect(extractPeriods("en 2025 respecto a 2023")).toMatchObject({ base: { year: 2023 }, target: { year: 2025 } });
  });
});

describe("evaluación de variaciones y tendencias", () => {
  const ev = (t: string, s = youth, target = y25, base: typeof y23 | null = y23) => evaluateStatClaim(interpretClaim(t), s, target, base);

  it("la causa del error de la 0.1: «bajó un 5 %» ya no se compara con la tasa", () => {
    const r = ev("el paro juvenil bajó un 5 %");
    expect(r.kind).toBe("change");
    expect(r.explanation).not.toContain("24,9 %)"); // no compara 5 con el nivel
  });
  it("tendencia correcta e incorrecta", () => {
    expect(ev("el paro juvenil ha bajado").verdict).toBe("matches");
    expect(ev("el paro juvenil ha subido").verdict).toBe("does_not_match");
  });
  it("variación en puntos", () => {
    expect(ev("el paro juvenil bajó 3,8 puntos").verdict).toBe("matches");
    expect(ev("el paro juvenil bajó 8 puntos").verdict).toBe("does_not_match");
  });
  it("«un X %» ambiguo: solo hay veredicto si ambas lecturas coinciden", () => {
    // 28,7 → 24,9: 3,8 puntos o un 13,2 % relativo.
    expect(ev("el paro juvenil bajó un 13 %").verdict).toBe("not_comparable");
    expect(ev("el paro juvenil bajó un 30 %").verdict).toBe("does_not_match");
  });
  it("en recuentos, la variación es relativa", () => {
    const r = ev("la población creció un 2,2 %", population, { value: 49_128_297, label: "2025" }, { value: 48_085_361, label: "2023" });
    expect(r.verdict).toBe("matches");
  });
  it("en series que ya son tasas, «creció un 3,7 %» es la tasa publicada", () => {
    expect(ev("el PIB creció un 3,7 %", gdp, { value: 3.7, label: "2024" }, { value: 2.4, label: "2023" }).verdict).toBe("matches");
  });
  it("estabilidad: ni subida ni bajada", () => {
    expect(ev("el paro juvenil ha bajado", youth, { value: 24.95, label: "2025" }, { value: 24.9, label: "2024" }).verdict).toBe("not_comparable");
  });
  it("proporción", () => {
    expect(ev("la población se duplicó", population, { value: 49_128_297, label: "2025" }, { value: 48_085_361, label: "2023" }).verdict).toBe("does_not_match");
  });
  it("sin periodo base no inventa la variación", () => {
    expect(ev("el paro juvenil ha bajado", youth, y25, null).verdict).toBe("not_comparable");
  });
});

describe("pipeline con las series nuevas", () => {
  const deps: Deps = { llm: new DemoLlm(), fetchImpl: fakeFetch(), mode: "demo", maxClaims: 8 };
  async function run(text: string) {
    const ex = await extract({ text, country: "ES", personal_data_ack: true }, deps);
    return assess({ claim: ex.claims[0]!, country: "ES" }, deps);
  }
  it("deuda pública", async () => {
    expect((await run("La deuda pública de España se situó en el 101,4 % del PIB en 2024.")).final.label).toBe("supported");
  });
  it("déficit (Eurostat lo publica en negativo)", async () => {
    const r = await run("El déficit público de España fue del 2,4 % del PIB en 2025.");
    expect(r.final.label).toBe("supported");
    expect(r.evidence[0]?.data?.value).toBe(2.4);
  });
  it("abandono escolar: tendencia desde un año", async () => {
    const r = await run("El abandono escolar temprano en España ha bajado desde 2023.");
    expect(r.final.label).toBe("supported");
    expect(r.evidence[0]?.data?.base_period).toBe("2023");
  });
  it("tendencia falsa entre dos años", async () => {
    expect((await run("El paro juvenil en España subió entre 2023 y 2025 sin parar.")).final.label).toBe("refuted");
  });
  it("incluye la evolución reciente para dar contexto", async () => {
    const r = await run("La deuda pública de España se situó en el 101,4 % del PIB en 2024.");
    expect(r.evidence[0]?.data?.history.map((h) => h.period)).toEqual(["2023", "2024"]);
  });
});
