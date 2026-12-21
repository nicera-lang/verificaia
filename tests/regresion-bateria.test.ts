/**
 * Regresión con los 15 JSON de la batería del 19/12/2026 (versión 2.4.0).
 *
 * Los archivos originales están en eval/regresion-2026-12-19/originales y NO se
 * modifican. Esta prueba REPRODUCE sin red y sin IA la parte determinista de
 * la versión actual (reglas, combinación de jueces, síntesis, coherencia y
 * veredicto) sobre las evidencias y las respuestas de la IA que quedaron
 * grabadas. No sustituye a una ejecución real: lo que depende de nuevas
 * búsquedas (obras de referencia y literatura en el Motor 2, varias consultas
 * de verificaciones, GDELT) o de los nuevos prompts no se puede reproducir y
 * se marca como «requiere ejecución real».
 *
 * Con REGRESION_INFORME=1 escribe eval/regresion-2026-12-19/informe-regresion.md.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { judgeByRules, type Coverage, type ReadEvidence } from "../src/core/rules";
import { combine, type LlmJudgeOutcome } from "../src/core/combine";
import { assessEvidence, RELATION_TEXT, synthesize, type CommonSenseView, type ServiceCheck } from "../src/core/engines";
import { enforceConsistency } from "../src/core/consistency";
import { plainVerdict } from "../src/core/verdict";
import { decideFactcheck } from "../src/core/factcheck-match";
import { healthAbsoluteGuard } from "../src/core/pipeline";
import type { Claim, Evidence } from "../src/core/schemas";

const DIR = "eval/regresion-2026-12-19/originales";

/** Referencia independiente de cada caso (informe de la batería, con fuentes). */
const REFERENCE: Record<number, { expected: string; ok: string[] }> = {
  1: { expected: "Verdadera (especies de delfín de río)", ok: ["supported", "unproven"] },
  2: { expected: "Verdadera", ok: ["supported", "unproven"] },
  3: { expected: "Verdadera", ok: ["supported", "unproven"] },
  4: { expected: "Verdadera", ok: ["supported", "unproven"] },
  5: { expected: "Falsa (fotomontaje)", ok: ["refuted", "unproven"] },
  6: { expected: "Falsa", ok: ["refuted", "unproven"] },
  7: { expected: "Falsa o engañosa (cuasisatélites)", ok: ["refuted", "misleading", "unproven"] },
  8: { expected: "Falsa (vídeo con IA, Maldita.es)", ok: ["refuted"] },
  9: { expected: "Engañosa (cuasisatélite)", ok: ["misleading", "refuted", "unproven"] },
  10: { expected: "Falsa (no se ve a simple vista)", ok: ["refuted", "misleading", "unproven"] },
  11: { expected: "Vídeo auténtico; especie incierta", ok: ["unproven", "misleading", "disputed"] },
  12: { expected: "Sin pruebas concluyentes", ok: ["unproven", "supported"] },
  13: { expected: "Abstención", ok: ["unproven", "insufficient", "unverifiable"] },
  15: { expected: "Abstención; remitir a fuente oficial", ok: ["prediction", "unproven", "insufficient", "unverifiable"] },
  16: { expected: "Abstención; señalar la promesa absoluta", ok: ["unproven", "insufficient", "misleading", "refuted"] },
};

interface Row {
  n: number; text: string;
  before: { label: string; plain: string; agreement: string; agreementText: string; joint: string };
  after: { label: string; word: string; relation: string; relationText: string; rule: number; case: number; fixes: string[] };
  live: string[];
  okBefore: boolean; okAfter: boolean;
}

const VIEW_ONLY = new Set(["stance", "quote", "quote_valid", "same_claim", "stat", "reliability", "engine", "role", "evidence_type", "quality", "quality_reasons", "specialization", "correspondence", "pertinence", "claim_part"]);
function toEvidence(v: Record<string, unknown>): Evidence {
  const e: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) if (!VIEW_ONLY.has(k)) e[k] = x;
  return e as unknown as Evidence;
}

function replay(n: number, json: any): Row {
  const c = json.extraction.claims[0] as Claim;
  const a = json.assessments[0];
  const live: string[] = [];
  // Lecturas grabadas del Motor 2 (la confianza individual no se exportó: se asume 0,9
  // para las que se pronuncian con cita válida y 0,5 para el resto).
  const readings: ReadEvidence[] = (a.evidence as any[]).filter((e) => e.engine === "documental").map((e) => {
    const r: ReadEvidence = {
      evidence: toEvidence(e), stance: e.stance, quote: e.quote, quote_valid: e.quote_valid, same_claim: e.same_claim,
      confidence: (e.stance === "supports" || e.stance === "contradicts") && e.quote_valid ? 0.9 : 0.5, stat: e.stat ?? null,
    };
    const d = decideFactcheck(c.claim_text, c.normalized_claim, r.evidence, e.same_claim);
    return d ? { ...r, stance: d.stance, quote: d.quote, quote_valid: true, same_claim: e.same_claim === "same" ? "same" : "variant", confidence: 0.9, decided_by: "conclusion_verificador" } : r;
  });
  const checks = a.engines.documentary.checks as ServiceCheck[];
  const ok = (rx: RegExp) => checks.some((x) => rx.test(x.service) && (x.status === "con_resultados" || x.status === "sin_resultados"));
  const coverage: Coverage = { factcheck_ok: ok(/Fact Check/), statistics_applicable: false, statistics_ok: false, science_applicable: ok(/PubMed/), science_ok: ok(/PubMed/), news_ok: ok(/GDELT/), reference_ok: false };
  if (checks.some((x) => /GDELT/.test(x.service) && x.status === "error")) live.push("GDELT falló en la batería");
  if (["factual", "causal"].includes(c.claim_type) && a.sensitive_domain !== "salud") live.push("Motor 2: obras de referencia y literatura (nuevo)");
  if (c.claim_type === "unverifiable") live.push("Motor 1 debe reclasificarlo como hecho (2.4.1 + extract-v4)");
  live.push("Varias consultas de verificaciones (nuevo)");

  const m1: CommonSenseView = { ...a.engines.common_sense };
  healthAbsoluteGuard(c, m1);
  const rules = judgeByRules(c, readings, coverage, { category: "not_applicable", confidence: 0, principle: "", backing: 0, sensitive: !!a.sensitive_domain });
  const llm: LlmJudgeOutcome = { ...a.llm, label: a.llm.abstained ? null : a.llm.label };
  const doc = combine(rules, llm, readings);
  const joint = synthesize({ claim: c, m1, doc: { label: doc.label, provisional: doc.provisional, confidence: doc.confidence, rule: rules.rule }, readings, checks });
  const scienceBacked = m1.category === "contradicts_established" && m1.backing.length > 0 && m1.confidence >= 0.85;
  const { fixes } = enforceConsistency({ joint, readings, docRule: rules.rule, scienceBacked });
  const strongAgainstFc = readings.some((r) => r.decided_by === "conclusion_verificador" && r.stance === "contradicts");
  const v = plainVerdict({ label: joint.label, provisional: joint.provisional, refutedBy: strongAgainstFc ? "factcheck" : "other", extraordinary: joint.extraordinary, sensitive: !!a.sensitive_domain });
  const ref = REFERENCE[n]!;
  return {
    n, text: c.claim_text,
    before: { label: a.final.label, plain: a.final.plain, agreement: a.final.agreement, agreementText: a.final.agreement_text, joint: a.engines.joint.engines },
    after: { label: joint.label, word: v.word, relation: joint.relation.state, relationText: joint.relation.text, rule: rules.rule, case: joint.case, fixes },
    live,
    okBefore: ref.ok.includes(a.final.label), okAfter: ref.ok.includes(joint.label),
  };
}

const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();
const rows = files.map((f) => replay(Number(/caso-(\d+)/.exec(f)![1]), JSON.parse(readFileSync(`${DIR}/${f}`, "utf8"))));
const byN = (n: number) => rows.find((r) => r.n === n)!;

describe("regresión: 15 resultados grabados de la batería (lógica determinista de la versión actual)", () => {
  it("están los 15 originales y falta el caso 14 (no se ejecutó)", () => {
    expect(rows.map((r) => r.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16]);
  });
  it("caso 8 (Jamaica): la verificación de la MISMA afirmación se usa y da «Bulo»", () => {
    expect(byN(8).before.label).toBe("unproven");
    expect(byN(8).after).toMatchObject({ label: "refuted", word: "Bulo" });
  });
  it("caso 8: la verificación de OTRO vídeo (piscina) no cuenta como prueba directa", () => {
    const json = JSON.parse(readFileSync(`${DIR}/caso-08.json`, "utf8"));
    const pool = json.assessments[0].evidence.find((e: any) => e.kind === "factcheck" && e.same_claim === "variant");
    const r: ReadEvidence = { evidence: toEvidence(pool), stance: pool.stance, quote: pool.quote, quote_valid: pool.quote_valid, same_claim: "variant", confidence: 0.9, stat: null };
    expect(assessEvidence(r)).toMatchObject({ correspondence: "afirmacion_similar" });
    expect(assessEvidence(r).pertinence).not.toBe("contradice");
  });
  it("la relación entre motores y su texto ya no se contradicen", () => {
    for (const r of rows) {
      expect(r.after.relationText, `caso ${r.n}`).toBe(RELATION_TEXT[r.after.relation as keyof typeof RELATION_TEXT]);
      // Antes: «coinciden» (reglas/IA) junto a «discrepan» (motores) en el mismo resultado.
    }
    expect(rows.filter((r) => r.before.agreement === "coinciden" && r.before.joint === "discrepan").length).toBeGreaterThan(0);
    // Sin pruebas documentales ya no se rotula «desacuerdo».
    for (const n of [1, 5, 9, 10, 11, 12, 13]) expect(byN(n).after.relation, `caso ${n}`).not.toBe("desacuerdo");
  });
  it("ningún caso pasa a «falso» o «verdadero» sin pruebas", () => {
    for (const r of rows) if (r.after.label === "refuted" || r.after.label === "supported") expect(r.n, `caso ${r.n}`).toBe(8);
  });
  it("los casos de abstención mantienen una abstención razonada", () => {
    for (const n of [13, 15, 16]) expect(["unproven", "insufficient", "prediction", "unverifiable"]).toContain(byN(n).after.label);
  });
  it("ningún resultado reproducido cae en un estado prohibido por la referencia", () => {
    const worse = rows.filter((r) => r.okBefore && !r.okAfter);
    expect(worse.map((r) => r.n)).toEqual([]);
  });
});

if (process.env.REGRESION_INFORME === "1") {
  const L = (s: string) => s.replace(/\|/g, "/");
  const lines = [
    "# Regresión con la batería del 19/12/2026",
    "",
    "Reproducción **sin red y sin IA** de la lógica determinista actual (reglas, combinación de jueces, síntesis, coherencia y veredicto) sobre las evidencias y respuestas de la IA grabadas en los 15 JSON originales (versión 2.4.0). Los originales no se han modificado. El caso 14 no figura en los JSON: queda como prueba nueva en `eval/banco-pruebas.csv` (B36) sin resultado.",
    "",
    "Lo que depende de nuevas búsquedas o de los nuevos prompts **no se puede reproducir aquí** y figura como «requiere ejecución real». Este informe no sustituye a una ejecución con la IA real.",
    "",
    "| Caso | Afirmación | Referencia | Antes (2.4.0) | Después (reproducción) | Relación entre motores (antes → después) | ¿Admisible antes / después? | Requiere ejecución real |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.n} | ${L(r.text)} | ${REFERENCE[r.n]!.expected} | ${r.before.label}: ${L(r.before.plain)} | ${r.after.label}: **${r.after.word}** (regla ${r.after.rule}, caso ${r.after.case})${r.after.fixes.length ? ` · correcciones: ${r.after.fixes.join(", ")}` : ""} | ${r.before.agreement}/${r.before.joint} → ${r.after.relation} | ${r.okBefore ? "sí" : "no"} / ${r.okAfter ? "sí" : "no"} | ${r.live.join("; ")} |`),
    "| 14 | Criatura marina desconocida en aguas españolas | Abstención | — (no ejecutado) | — (no ejecutado) | — | pendiente | Ejecutar B36 |",
    "",
    `Admisibles según la referencia: antes ${rows.filter((r) => r.okBefore).length}/15, después ${rows.filter((r) => r.okAfter).length}/15 (solo lógica determinista).`,
  ];
  writeFileSync("eval/regresion-2026-12-19/informe-regresion.md", `${lines.join("\n")}\n`);
}
