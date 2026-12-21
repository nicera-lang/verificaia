import { describe, expect, it } from "vitest";
// @ts-expect-error módulo JavaScript sin tipos
import { cohenKappa, metrics, norm, parseCsv, report } from "../scripts/metricas-corpus.mjs";

const CSV = `lote;id;tipo;texto;idioma;fecha_contenido;fuente_referencia;etiqueta_anotador_1;etiqueta_anotador_2;etiqueta_acordada;veredicto_verificaia;base_mostrada;segundos;observaciones
1;A;desmentido;"Texto; con punto y coma";es;;;Bulo;bulo;bulo;Falso;si;20;
1;B;verdadero;t;es;;;verdadero;verdadero;verdadero;Bulo;si;30;caso grave
1;C;desmentido;t;es;;;bulo;falso;bulo;Verdadero (provisional);no;40;
1;D;no_factual;t;es;;;Opinión;opinion;opinion;No verificado;;25;`;

describe("métricas del corpus", () => {
  it("normaliza las palabras de la interfaz", () => {
    expect(norm("Engañoso")).toBe("enganoso");
    expect(norm("No verificado")).toBe("no_verificado");
    expect(norm("Verdadero (provisional)")).toBe("verdadero");
    expect(norm("Predicción")).toBe("prediccion");
  });
  it("lee el CSV con comillas y punto y coma", () => {
    expect(parseCsv(CSV)[0].texto).toBe("Texto; con punto y coma");
  });
  it("kappa de Cohen: 1 con acuerdo total y menor con desacuerdo", () => {
    expect(cohenKappa(["a", "b"], ["a", "b"])).toBe(1);
    expect(cohenKappa(["a", "a", "b", "b"], ["a", "b", "a", "b"])).toBe(0);
  });
  it("cuenta falsos «Bulo», bulos no detectados y firmes sin base", () => {
    const m = metrics(parseCsv(CSV));
    expect(m.done).toBe(4);
    expect(m.sameSide).toBe(1);
    expect(m.falseNeg.map((r: { id: string }) => r.id)).toEqual(["B"]);
    expect(m.missed.map((r: { id: string }) => r.id)).toEqual(["C"]);
    expect(m.abstain).toBe(1);
    expect(m.firmNoBasis).toHaveLength(1);
    expect(report(m, ["x.csv"])).toContain("Falsos «Bulo/Falso»");
  });
});
