import { describe, expect, it } from "vitest";
// @ts-expect-error módulo JS del navegador sin tipos
import { globalAssessment, keyOfWord } from "../public/global-verdict.js";
// @ts-expect-error módulo JavaScript sin tipos
import { LABELS, norm } from "../scripts/metricas-corpus.mjs";

describe("2.14 · valoración global del texto", () => {
  it("basta un bulo o un dato falso para que el texto contenga desinformación", () => {
    const g = globalAssessment(["verdadero", "verdadero", "bulo"]);
    expect(g.key).toBe("desinformacion");
    expect(g.word).toBe("Contiene desinformación");
    expect(g.why).toContain("1 de 3 afirmaciones");
    expect(globalAssessment(["falso"]).key).toBe("desinformacion");
  });
  it("engañoso o parcial, sin falsos → información engañosa", () => {
    expect(globalAssessment(["verdadero", "enganoso"]).key).toBe("enganoso");
    expect(globalAssessment(["parcialmente_cierto", "opinion"]).key).toBe("enganoso");
  });
  it("todo lo comprobable cierto → sin desinformación detectada", () => {
    expect(globalAssessment(["verdadero", "mayoritariamente_cierto", "opinion"]).key).toBe("sin_desinformacion");
  });
  it("cierto con partes sin comprobar → comprobado solo en parte", () => {
    expect(globalAssessment(["verdadero", "no_verificado"]).key).toBe("en_parte");
  });
  it("nada comprobado → no se ha podido comprobar; solo opiniones → sin datos comprobables", () => {
    expect(globalAssessment(["no_verificado", "en_disputa"]).key).toBe("sin_comprobar");
    expect(globalAssessment(["opinion", "humor", "prediccion"]).key).toBe("sin_datos");
  });
  it("no atribuye intención a nadie", () => {
    for (const keys of [["bulo"], ["enganoso"], ["verdadero"], ["no_verificado"], ["opinion"]]) {
      const g = globalAssessment(keys);
      expect(`${g.word} ${g.why} ${g.advice}`).not.toMatch(/intencion|a propósito|mentiros|desinformador/i);
    }
  });
  it("traduce la palabra del enlace compartido a la clave", () => {
    expect(keyOfWord("Bulo")).toBe("bulo");
    expect(keyOfWord("Parcialmente cierto")).toBe("parcialmente_cierto");
    expect(keyOfWord("desconocida")).toBe("no_verificado");
  });
});

describe("2.14 · normalización de etiquetas del corpus", () => {
  it("acepta plurales, femeninos y mayúsculas", () => {
    expect(["bulos", "Falsos", "verdadera", "VERDADERO", "no verificados", "Opinión", "engañosas"].map((x) => norm(x)))
      .toEqual(["bulo", "falso", "verdadero", "verdadero", "no_verificado", "opinion", "enganoso"]);
  });
  it("«desinformación» no es una etiqueta de afirmación", () => {
    expect(LABELS).not.toContain(norm("desinformación"));
  });
});
