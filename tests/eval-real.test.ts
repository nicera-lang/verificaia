/**
 * Evaluación con casos REALES (eval/casos-reales.csv) contra la IA y las fuentes
 * de verdad. Solo se ejecuta con EVAL_REAL=1 y claves en el entorno; escribe
 * eval/informe.md. No forma parte de las pruebas normales (cuesta tokens).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MistralLlm, WorkersAiLlm, workersAiRest, type Llm } from "../src/core/llm";
import { assess, extract } from "../src/core/pipeline";
import { LABELS } from "../src/core/states";

const CF = !!process.env.CF_ACCOUNT_ID && !!process.env.CF_API_TOKEN;
const RUN = process.env.EVAL_REAL === "1" && (CF || !!process.env.MISTRAL_API_KEY);
const AI_MODEL = process.env.AI_MODEL ?? "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
const GRAVE = new Set(["refuted>supported", "supported>refuted"]);
const ABSTAIN = new Set(["insufficient", "unproven"]);

interface Case { id: string; afirmacion: string; esperado: string; fuente: string }

export function readCases(csv: string): Case[] {
  return csv.split(/\r?\n/).slice(1).filter((l) => l.trim()).map((l) => {
    const [id = "", afirmacion = "", esperado = "", fuente = ""] = l.split(";");
    return { id: id.trim(), afirmacion: afirmacion.trim(), esperado: esperado.trim(), fuente: fuente.trim() };
  });
}

describe("conjunto de casos reales", () => {
  it("el CSV está bien formado y usa etiquetas válidas", () => {
    const cases = readCases(readFileSync("eval/casos-reales.csv", "utf8"));
    expect(cases.length).toBeGreaterThan(0);
    for (const c of cases) {
      expect(c.id, `fila sin id: ${c.afirmacion}`).not.toBe("");
      expect(LABELS as readonly string[], `etiqueta no válida en ${c.id}`).toContain(c.esperado);
      expect(c.afirmacion.length, `afirmación demasiado corta en ${c.id}`).toBeGreaterThanOrEqual(20);
    }
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });
});

describe.runIf(RUN)("evaluación real (EVAL_REAL=1)", () => {
  it("ejecuta los casos y escribe el informe", async () => {
    const cases = readCases(readFileSync("eval/casos-reales.csv", "utf8"));
    // Por defecto, el mismo proveedor que la web (Workers AI); Mistral si no hay credenciales de Cloudflare.
    const llm: Llm = CF
      ? new WorkersAiLlm(workersAiRest(process.env.CF_ACCOUNT_ID!, process.env.CF_API_TOKEN!), AI_MODEL, AI_MODEL)
      : new MistralLlm({
          apiKey: process.env.MISTRAL_API_KEY!,
          readerModel: process.env.LLM_MODEL_READER ?? "mistral-small-latest",
          judgeModel: process.env.LLM_MODEL_JUDGE ?? "mistral-large-latest",
        });
    const deps = { llm, fetchImpl: fetch, mode: "live" as const, factcheckKey: process.env.FACTCHECK_API_KEY, maxClaims: 1, contactEmail: "nicera@unex.es" };
    const rows: string[] = [];
    let ok = 0, grave = 0, abst = 0, fallback = 0;
    for (const c of cases) {
      let got = "error";
      try {
        const ex = await extract({ text: c.afirmacion, country: "ES", personal_data_ack: true }, deps);
        if (ex.limitations.some((l) => l.includes("separador automático"))) fallback++;
        const claim = ex.claims[0];
        got = claim ? (await assess({ claim, country: "ES" }, deps)).final.label : "sin_afirmacion";
      } catch (e) {
        got = `error: ${(e as Error).message.slice(0, 60)}`;
      }
      if (got === c.esperado) ok++;
      if (GRAVE.has(`${c.esperado}>${got}`)) grave++;
      if (ABSTAIN.has(got) && !ABSTAIN.has(c.esperado)) abst++;
      rows.push(`| ${c.id} | ${c.esperado} | ${got} | ${got === c.esperado ? "✓" : GRAVE.has(`${c.esperado}>${got}`) ? "✗ GRAVE" : "✗"} |`);
      await new Promise((r) => setTimeout(r, 1_200)); // respeta el límite del proveedor
    }
    const n = cases.length;
    const pct = (x: number) => `${((100 * x) / n).toFixed(1)} %`;
    writeFileSync("eval/informe.md", [
      `# Informe de evaluación (${new Date().toISOString().slice(0, 10)})`, "",
      `Proveedor: ${llm.name} · Casos: ${n} · Acierto exacto: ${ok} (${pct(ok)}) · Errores graves: ${grave} · Abstenciones indebidas: ${abst} (${pct(abst)}) · Extracción sin IA: ${fallback}`, "",
      "| Caso | Esperado | Obtenido | |", "| --- | --- | --- | --- |", ...rows, "",
    ].join("\n"));
    expect(grave, "Hay errores graves: revisa eval/informe.md").toBe(0);
  }, 3_600_000);
});
