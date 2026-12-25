import { describe, expect, it } from "vitest";
// @ts-expect-error módulo JavaScript sin tipos
import { outcomeLabel, queries, report } from "../scripts/metricas-uso.mjs";

describe("informe de uso (Analytics Engine)", () => {
  it("cuenta con _sample_interval y limita los días a un número", () => {
    const q = queries(7);
    expect(q.porRuta).toContain("SUM(_sample_interval)");
    expect(q.porDia).toContain("INTERVAL '7' DAY");
    expect(Object.values(q).every((s) => (s as string).includes("FORMAT JSON"))).toBe(true);
  });
  it("traduce los resultados y escribe el informe", () => {
    expect(outcomeLabel("bulo.sin_base")).toBe("bulo (sin fuente enlazada)");
    const md = report({ porDia: [{ dia: "2026-12-21 00:00:00", analisis: "12" }], porRuta: [{ ruta: "/api/v1/claims/extract", codigo: "200", peticiones: "12", ms_medio: "8000" }], veredictos: [{ resultado: "no_verificado", afirmaciones: "9" }], errores: [] }, 7);
    expect(md).toContain("**Análisis completados:** 12");
    expect(md).toContain("8 s");
    expect(md).toContain("no verificado");
  });
});
