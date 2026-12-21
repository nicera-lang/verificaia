/**
 * Comparación de modelos de Workers AI sobre una muestra del banco de pruebas.
 * Solo se ejecuta con EVAL_MODELOS=1 y credenciales de Cloudflare (cuesta
 * cuota de IA). Escribe eval/informe-modelos.md con acierto, errores graves,
 * respuestas no válidas, tiempo y coste estimado por verificación.
 *
 *   MODELOS="@cf/meta/llama-3.1-8b-instruct-fp8-fast,@cf/zai-org/glm-4.7-flash" CASOS=12
 */
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WorkersAiLlm, workersAiRest } from "../src/core/llm";
import { assess, extract } from "../src/core/pipeline";
import { readBank } from "./eval-banco.test";

const RUN = process.env.EVAL_MODELOS === "1" && !!process.env.CF_ACCOUNT_ID && !!process.env.CF_API_TOKEN;
const DEFAULT_MODELS = ["@cf/meta/llama-3.1-8b-instruct-fp8-fast", "@cf/zai-org/glm-4.7-flash", "@cf/google/gemma-4-26b-a4b-it"];

/**
 * Neuronas por millón de tokens (entrada, salida), según la página de precios
 * de Workers AI (consultada el 21/12/2026). 1.000 neuronas = 0,011 $; 10.000 gratis al día.
 */
export const NEURONS_PER_M: Record<string, [number, number]> = {
  "@cf/meta/llama-3.1-8b-instruct-fp8-fast": [4119, 34868],
  "@cf/zai-org/glm-4.7-flash": [5500, 36400],
  "@cf/google/gemma-4-26b-a4b-it": [9091, 27273],
  "@cf/mistralai/mistral-small-3.1-24b-instruct": [31876, 50488],
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": [26668, 204805],
  "@cf/openai/gpt-oss-20b": [18182, 27273],
  "@cf/meta/llama-4-scout-17b-16e-instruct": [24545, 77273],
};

/** Una muestra variada: se toma un caso de cada categoría por turnos hasta llegar a n. */
export function sample<T extends { categoria: string }>(rows: T[], n: number): T[] {
  const byCat = new Map<string, T[]>();
  for (const r of rows) byCat.set(r.categoria, [...(byCat.get(r.categoria) ?? []), r]);
  const out: T[] = [];
  for (let round = 0; out.length < n; round++) {
    let added = false;
    for (const list of byCat.values()) {
      const item = list[round];
      if (item && out.length < n) { out.push(item); added = true; }
    }
    if (!added) break;
  }
  return out;
}

const fits = (allowed: string[], got: string) => allowed.includes("*") || allowed.includes(got);

describe("muestra para comparar modelos", () => {
  it("cubre categorías distintas antes de repetir", () => {
    const rows = readBank(readFileSync("eval/banco-pruebas.csv", "utf8")).filter((r) => !r.texto.startsWith("(manual)"));
    const s = sample(rows, 12);
    expect(s).toHaveLength(12);
    expect(new Set(s.map((r) => r.categoria)).size).toBe(12);
  });
});

describe.runIf(RUN)("comparación de modelos (EVAL_MODELOS=1)", () => {
  it("compara los modelos y escribe eval/informe-modelos.md", async () => {
    const models = (process.env.MODELOS ?? "").split(",").map((m) => m.trim()).filter(Boolean);
    const list = models.length ? models : DEFAULT_MODELS;
    const n = Math.max(1, Math.min(Number(process.env.CASOS ?? 12) || 12, 40));
    const rows = sample(readBank(readFileSync("eval/banco-pruebas.csv", "utf8")).filter((r) => !r.texto.startsWith("(manual)")), n);
    const summary: string[] = [];
    const detail: string[] = [];
    for (const model of list) {
      const llm = new WorkersAiLlm(workersAiRest(process.env.CF_ACCOUNT_ID!, process.env.CF_API_TOKEN!), model, model);
      const deps = { llm, fetchImpl: fetch, mode: "live" as const, factcheckKey: process.env.FACTCHECK_API_KEY, maxClaims: 2, contactEmail: "nicera@unex.es", openalexKey: process.env.OPENALEX_API_KEY };
      let ok = 0, grave = 0, invalid = 0, errors = 0, ms = 0;
      for (const r of rows) {
        const t = Date.now();
        let joint = "—";
        try {
          const ex = await extract({ text: r.texto, country: "ES", personal_data_ack: true, reference_date: r.fecha || undefined, headline: r.titular || undefined }, deps);
          if (ex.limitations.some((l) => l.includes("separador automático"))) invalid++;
          const claim = ex.claims[0];
          joint = claim ? (await assess({ claim, country: "ES", reference_date: r.fecha || undefined }, deps)).engines.joint.label : "sin_afirmacion";
        } catch (e) {
          errors++;
          joint = `error: ${(e as Error).message.slice(0, 40)}`;
        }
        ms += Date.now() - t;
        const isOk = fits(r.ok, joint);
        const isGrave = r.bad.includes(joint);
        if (isOk) ok++;
        if (isGrave) grave++;
        detail.push(`| ${model.split("/").pop()} | ${r.id} | ${r.categoria} | ${joint} | ${isGrave ? "✗ GRAVE" : isOk ? "✓" : "✗"} |`);
        await new Promise((res) => setTimeout(res, 6_000)); // GDELT pide espaciar las consultas
      }
      const u = llm.usage;
      const [nin, nout] = NEURONS_PER_M[model] ?? [NaN, NaN];
      const neurons = (u.prompt_tokens * nin + u.completion_tokens * nout) / 1_000_000;
      const perCase = neurons / rows.length;
      const perDay = perCase > 0 ? Math.floor(10_000 / perCase) : NaN;
      summary.push(`| ${model} | ${ok}/${rows.length} | ${grave} | ${invalid} | ${errors} | ${u.truncated} | ${(ms / rows.length / 1000).toFixed(0)} s | ${u.prompt_tokens ? Math.round(perCase) : "—"} | ${Number.isFinite(perDay) ? perDay : "—"} |`);
    }
    writeFileSync("eval/informe-modelos.md", [
      `# Comparación de modelos de Workers AI (${new Date().toISOString().slice(0, 10)})`, "",
      `Muestra: ${rows.length} casos del banco de pruebas, uno por categoría. Los casos los preparó el propio equipo: sirven para comparar modelos entre sí, no como validación científica.`, "",
      "| Modelo | Admisibles | Graves | Extracción sin IA | Errores | Respuestas cortadas | Tiempo medio | Neuronas por caso | Casos/día gratis |",
      "| --- | --- | --- | --- | --- | --- | --- | --- | --- |", ...summary, "",
      "«Neuronas por caso» sale de los tokens que informa Cloudflare y de la tabla de precios del 21/12/2026. «Casos/día gratis» = 10.000 neuronas ÷ neuronas por caso.", "",
      "## Detalle", "", "| Modelo | Caso | Categoría | Conjunta | |", "| --- | --- | --- | --- | --- |", ...detail, "",
    ].join("\n"));
  }, 7_200_000);
});
