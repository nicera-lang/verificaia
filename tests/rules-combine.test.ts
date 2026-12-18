import { describe, expect, it } from "vitest";
import { judgeByRules, type Coverage, type ReadEvidence } from "../src/core/rules";
import { combine, sanitizeLlmVerdict } from "../src/core/combine";
import type { Claim, Evidence } from "../src/core/schemas";
import { morePrudent } from "../src/core/states";

const claim = (over: Partial<Claim> = {}): Claim => ({
  id: "c1",
  claim_text: "El paro juvenil fue del 15 % en 2024",
  normalized_claim: "El paro juvenil en España fue del 15 % en 2024",
  claim_type: "statistical",
  temporal_scope: "2024",
  geographic_scope: "ES",
  checkworthy: 0.9,
  span: [0, 36],
  ...over,
});

const ev = (over: Partial<Evidence> = {}): Evidence => ({
  id: "e1",
  kind: "statistic",
  source_name: "Eurostat",
  url: "https://ec.europa.eu/eurostat/api/x",
  title: "t",
  published_at: null,
  retrieved_at: "2026-12-10T00:00:00Z",
  fragment: "f",
  rating: null,
  data: null,
  ...over,
});

const statReading = (verdict: "matches" | "does_not_match", id = "e1"): ReadEvidence => ({
  evidence: ev({ id }),
  stance: verdict === "matches" ? "supports" : "contradicts",
  quote: "f",
  quote_valid: true,
  same_claim: "not_applicable",
  confidence: 1,
  stat: { verdict, kind: "level", claimed: null, official: 26.5, base_official: null, difference: 1, tolerance: 0.5, explanation: "x" },
  stat_role: "claimed_period",
});

const fcReading = (stance: "supports" | "contradicts", rating: string, over: Partial<ReadEvidence> = {}): ReadEvidence => ({
  evidence: ev({ id: "f1", kind: "factcheck", source_name: "Newtral", url: "https://www.newtral.es/bulo-x/", published_at: "2025-03-01", rating, fragment: `Conclusión: ${rating}` }),
  stance,
  quote: `Conclusión: ${rating}`,
  quote_valid: true,
  same_claim: "same",
  confidence: 0.9,
  stat: null,
  ...over,
});

const full: Coverage = { factcheck_ok: true, statistics_applicable: true, statistics_ok: true };

describe("juez de reglas", () => {
  it("los tipos no factuales fijan el estado", () => {
    expect(judgeByRules(claim({ claim_type: "opinion" }), [], full).label).toBe("opinion");
    expect(judgeByRules(claim({ claim_type: "satire" }), [], full).label).toBe("satire");
    expect(judgeByRules(claim({ claim_type: "prediction" }), [], full).label).toBe("prediction");
    expect(judgeByRules(claim({ checkworthy: 0.1 }), [], full).label).toBe("unverifiable");
  });

  it("la ausencia de evidencia nunca refuta", () => {
    const r = judgeByRules(claim(), [], full);
    expect(r.label).toBe("unproven");
    expect(judgeByRules(claim(), [], { ...full, statistics_applicable: false }).label).toBe("insufficient");
  });

  it("sin fuentes disponibles: información insuficiente", () => {
    expect(judgeByRules(claim(), [], { factcheck_ok: false, statistics_applicable: true, statistics_ok: false }).label).toBe("insufficient");
  });

  it("dato oficial que no coincide: refutada", () => {
    expect(judgeByRules(claim(), [statReading("does_not_match")], full).label).toBe("refuted");
  });

  it("dato oficial que coincide: respaldada", () => {
    expect(judgeByRules(claim(), [statReading("matches")], full).label).toBe("supported");
  });

  it("verificador que la califica de engañosa", () => {
    expect(judgeByRules(claim(), [fcReading("contradicts", "Engañoso")], full).label).toBe("misleading");
  });

  it("verificación de otra afirmación no cuenta", () => {
    expect(judgeByRules(claim(), [fcReading("contradicts", "Falso", { same_claim: "different", stance: "neutral" })], full).label).toBe("unproven");
  });

  it("cita no literal anula la verificación previa", () => {
    expect(judgeByRules(claim(), [fcReading("contradicts", "Falso", { quote_valid: false })], full).label).toBe("unproven");
  });

  it("fuentes independientes en ambos sentidos: en disputa", () => {
    expect(judgeByRules(claim(), [statReading("matches"), fcReading("contradicts", "Falso")], full).label).toBe("disputed");
  });

  it("coincide en su periodo pero no con el último dato: desactualizada", () => {
    const latest = { ...statReading("does_not_match", "e2"), stat_role: "latest" as const };
    expect(judgeByRules(claim(), [statReading("matches"), latest], full).label).toBe("outdated");
  });
});

describe("doble verificación", () => {
  const rulesRefuted = judgeByRules(claim(), [statReading("does_not_match")], full);
  const readings = [statReading("does_not_match")];
  const verdict = (label: "refuted" | "supported" | "insufficient", ids = ["e1"]) =>
    sanitizeLlmVerdict({ label, rationale: "r", cited_evidence_ids: ids, confidence: 0.9, what_would_change: "w" }, readings.map((r) => r.evidence), readings, rulesRefuted);

  it("coinciden con dato oficial: firme y confianza alta", () => {
    const f = combine(rulesRefuted, verdict("refuted"), readings);
    expect(f).toMatchObject({ label: "refuted", provisional: false, agreement: "coinciden", confidence: "alta" });
  });

  it("el LLM no puede confirmar sin evidencia que la apoye", () => {
    const v = verdict("supported");
    expect(v.abstained).toBe(true);
    expect(combine(rulesRefuted, v, readings).agreement).toBe("solo_reglas");
  });

  it("se descartan citas a evidencias inexistentes", () => {
    const v = verdict("refuted", ["e1", "inventada"]);
    expect(v.dropped_citations).toEqual(["inventada"]);
  });

  it("discrepancia de sentido sin dato oficial: en disputa", () => {
    const fc = [fcReading("contradicts", "Falso")];
    const rules = judgeByRules(claim(), fc, full);
    const llmOut = sanitizeLlmVerdict(
      { label: "supported", rationale: "r", cited_evidence_ids: ["f1"], confidence: 0.9, what_would_change: "w" },
      fc.map((r) => r.evidence),
      [{ ...fc[0]!, stance: "supports" }],
      rules,
    );
    const f = combine(rules, llmOut, fc);
    expect(f).toMatchObject({ label: "disputed", provisional: true, agreement: "discrepan_sentido" });
  });

  it("orden de prudencia", () => {
    expect(morePrudent("supported", "misleading")).toBe("misleading");
    expect(morePrudent("insufficient", "refuted")).toBe("insufficient");
  });
});
