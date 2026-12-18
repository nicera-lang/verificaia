/**
 * Banco de evaluación inicial (sintético, con datos oficiales reales simulados).
 * Sirve de prueba de regresión: si un cambio de reglas o prompts empeora
 * estos casos, la integración continua falla.
 *
 * IMPORTANTE: no mide la calidad real del sistema. Para eso hace falta un
 * conjunto etiquetado por verificadores profesionales (ver README).
 */
import { describe, expect, it } from "vitest";
import { assess, extract } from "../src/core/pipeline";
import { DemoLlm } from "../src/core/llm";
import type { Label } from "../src/core/states";
import { fakeFetch } from "./fixtures";

interface Case {
  text: string;
  expected: Label;
}

const CASES: Case[] = [
  { text: "El paro juvenil en España fue del 26,5 % en 2024 según Eurostat.", expected: "supported" },
  { text: "El paro juvenil en España fue del 40 % en 2024 según algunos medios.", expected: "refuted" },
  { text: "La inflación media de España fue del 2,9 % en 2024 según los datos.", expected: "supported" },
  { text: "La inflación media de España fue del 6 % en 2024 según un tuit.", expected: "refuted" },
  { text: "España tenía 48,6 millones de habitantes en 2024 según el padrón.", expected: "supported" },
  { text: "España tenía 52 millones de habitantes en 2024 según un vídeo viral.", expected: "refuted" },
  { text: "El PIB de España creció un 3,7 % en 2024 según las cuentas nacionales.", expected: "supported" },
  { text: "En noviembre de 2025 el IPC subió un 3 % en España respecto al año anterior.", expected: "supported" },
  { text: "Creo que es una vergüenza cómo se gestionan los presupuestos públicos.", expected: "opinion" },
  { text: "La inflación será del 10 % el año que viene según un analista.", expected: "prediction" },
  { text: "El alcalde inauguró ayer un nuevo polideportivo municipal en el barrio.", expected: "insufficient" },
  { text: "Las vacunas contienen chips 5G para controlar a la población.", expected: "refuted" },
  { text: "El paro juvenil en España ha bajado entre 2023 y 2025 según los datos.", expected: "supported" },
  { text: "El paro juvenil en España subió entre 2023 y 2025 sin parar.", expected: "refuted" },
  { text: "La deuda pública de España se situó en el 101,4 % del PIB en 2024.", expected: "supported" },
  { text: "El déficit público de España fue del 6 % del PIB en 2025 según un partido.", expected: "refuted" },
  { text: "La población de España se duplicó entre 2023 y 2025 por la inmigración.", expected: "refuted" },
  { text: "El abandono escolar temprano en España ha subido desde 2023.", expected: "refuted" },
];

describe("banco de evaluación inicial", () => {
  it("alcanza la exactitud mínima y nunca refuta sin evidencia", async () => {
    const deps = { llm: new DemoLlm(), fetchImpl: fakeFetch(), mode: "demo" as const, maxClaims: 8 };
    let correct = 0;
    const failures: string[] = [];
    for (const c of CASES) {
      const ex = await extract({ text: c.text, country: "ES", personal_data_ack: true }, deps);
      const claim = ex.claims[0]!;
      const r = await assess({ claim, country: "ES" }, deps);
      if (r.final.label === c.expected) correct++;
      else failures.push(`${c.text} → ${r.final.label} (esperado ${c.expected})`);
      // Invariantes de seguridad del método:
      if (r.final.label === "refuted") {
        expect(r.evidence.some((e) => e.stance === "contradicts")).toBe(true);
      }
      for (const e of r.evidence) if (e.quote && e.kind === "factcheck") expect(e.quote_valid).toBe(true);
    }
    const accuracy = correct / CASES.length;
    console.log(`Exactitud en el banco sintético: ${(accuracy * 100).toFixed(0)} % (${correct}/${CASES.length})`);
    expect(failures).toEqual([]);
  });
});
