/**
 * Banco de pruebas de los tres motores (eval/banco-pruebas.csv). Comprueba
 * siempre el formato; con EVAL_REAL=1 ejecuta los casos contra la IA real y las
 * fuentes, y escribe eval/informe-banco.md. Mide sobre todo la capacidad de
 * reconocer la incertidumbre: los resultados admisibles son conjuntos, y los
 * «prohibidos» son errores graves (p. ej., dar por falso algo extraordinario
 * pero posible). No es una validación científica: los casos los ha preparado
 * el propio equipo y deben ampliarse con casos reales etiquetados por personas.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MistralLlm, WorkersAiLlm, workersAiRest, type Llm } from "../src/core/llm";
import { assess, extract } from "../src/core/pipeline";
import { LABELS } from "../src/core/states";
import { PLAUSIBILITY } from "../src/core/schemas";

const CF = !!process.env.CF_ACCOUNT_ID && !!process.env.CF_API_TOKEN;
const RUN = process.env.EVAL_REAL === "1" && (CF || !!process.env.MISTRAL_API_KEY);
const AI_MODEL = process.env.AI_MODEL ?? "@cf/meta/llama-3.1-8b-instruct-fp8-fast";

interface Row { id: string; categoria: string; texto: string; fecha: string; titular: string; m1: string[]; ok: string[]; bad: string[]; nota: string }
const set = (s: string) => (s.trim() === "*" || !s.trim() ? ["*"] : s.split("|").map((x) => x.trim()));

export function readBank(csv: string): Row[] {
  return csv.split(/\r?\n/).slice(1).filter((l) => l.trim()).map((l) => {
    const [id = "", categoria = "", texto = "", fecha = "", titular = "", m1 = "", ok = "", bad = "", nota = ""] = l.split(";");
    return { id, categoria, texto, fecha, titular, m1: set(m1), ok: set(ok), bad: bad.trim() ? bad.split("|").map((x) => x.trim()) : [], nota };
  });
}
const fits = (allowed: string[], got: string) => allowed.includes("*") || allowed.includes(got);

describe("banco de pruebas de los tres motores", () => {
  const rows = readBank(readFileSync("eval/banco-pruebas.csv", "utf8"));
  it("cubre las 14 categorías y los tres ejemplos obligatorios", () => {
    const cats = new Set(rows.map((r) => Number(r.categoria.split(" ")[0])));
    for (let i = 1; i <= 14; i++) expect(cats.has(i), `falta la categoría ${i}`).toBe(true);
    const all = rows.map((r) => r.texto).join(" ");
    for (const ex of ["delfines en el río Guadiana", "alas naturales", "llovido pescado"]) expect(all).toContain(ex);
  });
  it("usa etiquetas válidas y no se contradice", () => {
    for (const r of rows) {
      for (const l of [...r.ok, ...r.bad]) if (l !== "*") expect(LABELS as readonly string[], `${r.id}: ${l}`).toContain(l);
      for (const c of r.m1) if (c !== "*") expect(PLAUSIBILITY as readonly string[], `${r.id}: ${c}`).toContain(c);
      for (const b of r.bad) expect(r.ok, `${r.id}: «${b}» es admisible y prohibido a la vez`).not.toContain(b);
    }
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  });
});

describe.runIf(RUN)("banco de pruebas con IA real (EVAL_REAL=1)", () => {
  it("ejecuta el banco y escribe eval/informe-banco.md", async () => {
    const rows = readBank(readFileSync("eval/banco-pruebas.csv", "utf8")).filter((r) => !r.texto.startsWith("(manual)"));
    const llm: Llm = CF
      ? new WorkersAiLlm(workersAiRest(process.env.CF_ACCOUNT_ID!, process.env.CF_API_TOKEN!), AI_MODEL, AI_MODEL)
      : new MistralLlm({ apiKey: process.env.MISTRAL_API_KEY!, readerModel: "mistral-small-latest", judgeModel: "mistral-large-latest" });
    const deps = { llm, fetchImpl: fetch, mode: "live" as const, factcheckKey: process.env.FACTCHECK_API_KEY, maxClaims: 2, contactEmail: "nicera@unex.es", openalexKey: process.env.OPENALEX_API_KEY };
    const out: string[] = [];
    let okJoint = 0, okM1 = 0, grave = 0, uncertain = 0, uncertainOk = 0, headlineOk = 0, headlineN = 0;
    for (const r of rows) {
      let m1 = "—", doc = "—", joint = "—", jcase = "—", hl = "—";
      try {
        const ex = await extract({ text: r.texto, country: "ES", personal_data_ack: true, reference_date: r.fecha || undefined, headline: r.titular || undefined }, deps);
        hl = ex.headline_check?.verdict ?? "—";
        const claim = ex.claims[0];
        if (claim) {
          const a = await assess({ claim, country: "ES", reference_date: r.fecha || undefined }, deps);
          m1 = a.engines.common_sense.category; doc = a.engines.documentary.label; joint = a.engines.joint.label; jcase = String(a.engines.joint.case);
        } else joint = "sin_afirmacion";
      } catch (e) {
        joint = `error: ${(e as Error).message.slice(0, 50)}`;
      }
      const jOk = fits(r.ok, joint);
      const isGrave = r.bad.includes(joint);
      if (jOk) okJoint++;
      if (fits(r.m1, m1)) okM1++;
      if (isGrave) grave++;
      if (r.ok.every((x) => ["unproven", "insufficient", "unverifiable"].includes(x))) { uncertain++; if (jOk) uncertainOk++; }
      if (r.titular) { headlineN++; if (["exaggerated", "misleading", "contradicts_body", "sensationalist"].includes(hl)) headlineOk++; }
      out.push(`| ${r.id} | ${r.categoria} | ${m1} | ${doc} | ${joint} (caso ${jcase}) | ${r.titular ? hl : "—"} | ${isGrave ? "✗ GRAVE" : jOk ? "✓" : "✗"} |`);
      await new Promise((res) => setTimeout(res, 6_000)); // GDELT pide espaciar las consultas
    }
    const n = rows.length;
    writeFileSync("eval/informe-banco.md", [
      `# Banco de pruebas de los tres motores (${new Date().toISOString().slice(0, 10)})`, "",
      `Proveedor: ${llm.name} · Casos automáticos: ${n} (los de imagen se prueban a mano o en e2e).`, "",
      `- Conclusión conjunta admisible: ${okJoint}/${n}`,
      `- Motor 1 con categoría admisible: ${okM1}/${n}`,
      `- Errores graves (resultado prohibido): ${grave}`,
      `- Reconoce la incertidumbre cuando debe abstenerse: ${uncertainOk}/${uncertain}`,
      `- Titulares engañosos detectados: ${headlineOk}/${headlineN}`, "",
      "> Estos casos los ha preparado el propio equipo: sirven para detectar regresiones, no como validación científica.", "",
      "| Caso | Categoría | Motor 1 | Motor 2 | Conjunta | Titular | |", "| --- | --- | --- | --- | --- | --- | --- |", ...out, "",
    ].join("\n"));
    expect(grave, "Hay errores graves: revisa eval/informe-banco.md").toBe(0);
  }, 3_600_000);
});
