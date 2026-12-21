/** v2.6: reglas 12 y 15, correspondencia, coherencia interna y veredictos con matiz. */
import { describe, expect, it } from "vitest";
import { isStrong, judgeByRules, type Coverage, type ReadEvidence } from "../src/core/rules";
import { assessEvidence, RELATION_TEXT, type JointView } from "../src/core/engines";
import { enforceConsistency } from "../src/core/consistency";
import { plainVerdict } from "../src/core/verdict";
import { ratingNuance } from "../src/core/factcheck-match";
import type { Claim, Evidence } from "../src/core/schemas";

const claim = (text: string, over: Partial<Claim> = {}): Claim => ({
  id: "c1", claim_text: text, normalized_claim: text, claim_type: "factual", temporal_scope: null, geographic_scope: "ES", checkworthy: 0.8, span: [0, text.length], ...over,
});
const ev = (kind: Evidence["kind"], fragment: string, over: Partial<Evidence> = {}): Evidence => ({
  id: `${kind}_1`, kind, source_name: kind === "reference" ? "Wikipedia" : "Fuente", url: "https://es.wikipedia.org/wiki/X", title: "X",
  published_at: null, retrieved_at: "2026-12-19", fragment, rating: null, data: null, ...over,
});
const read = (e: Evidence, stance: ReadEvidence["stance"], same: ReadEvidence["same_claim"] = "same", quote: string | null = e.fragment.slice(0, 40)): ReadEvidence =>
  ({ evidence: e, stance, quote, quote_valid: !!quote, same_claim: same, confidence: 0.9, stat: null });
const cov = (o: Partial<Coverage> = {}): Coverage => ({ factcheck_ok: true, statistics_applicable: false, statistics_ok: false, ...o });

describe("Regla 12: abstención solo por falta de datos", () => {
  it("si además de verificaciones se consultaron obras de referencia, no es «insufficient» sino «sin evidencias» (regla 11)", () => {
    expect(judgeByRules(claim("En Venus un día dura más que un año."), [], cov({ reference_ok: true }), null).rule).toBe(11);
    expect(judgeByRules(claim("En Venus un día dura más que un año."), [], cov(), null).rule).toBe(12);
  });
});

describe("Regla 15: conocimiento establecido documentado", () => {
  const venus = claim("En Venus, un día dura más que un año.");
  const wiki = ev("reference", "En Venus, el día sidéreo dura 243 días terrestres y el año 225 días, por lo que un día dura más que un año.");
  it("una obra de referencia que lo recoge con cita literal → confirmada (regla 15)", () => {
    expect(judgeByRules(venus, [read(wiki, "supports")], cov({ reference_ok: true }), null)).toMatchObject({ label: "supported", rule: 15 });
  });
  it("una obra de referencia que dice lo contrario → refutada (regla 15)", () => {
    expect(judgeByRules(claim("La Gran Muralla China se ve a simple vista desde el espacio."), [read(ev("reference", "La Gran Muralla no es visible a simple vista desde la órbita terrestre."), "contradicts")], cov({ reference_ok: true }), null)).toMatchObject({ label: "refuted", rule: 15 });
  });
  it("no se aplica a sucesos con fecha, ni en temas sensibles, ni sin cita literal", () => {
    expect(judgeByRules(claim("Se vieron delfines en el Guadiana en 2025.", { temporal_scope: "2025" }), [read(wiki, "supports")], cov({ reference_ok: true }), null).rule).not.toBe(15);
    expect(judgeByRules(venus, [read(wiki, "supports")], cov({ reference_ok: true }), { category: "not_applicable", confidence: 0, principle: "", backing: 0, sensitive: true }).rule).not.toBe(15);
    expect(judgeByRules(venus, [read(wiki, "supports", "same", null)], cov({ reference_ok: true }), null).rule).not.toBe(15);
  });
});

describe("Correspondencia: contenido parecido no es prueba", () => {
  const fc = ev("factcheck", 'Afirmación revisada: "Tiburones en la piscina de un resort de Jamaica". Conclusión: Falso.', { rating: "Falso", source_name: "Newtral", url: "https://www.newtral.es/bulo-tiburones/", published_at: "2025-10-29" });
  it("una verificación «variante» no es prueba sólida y se marca como afirmación parecida", () => {
    const r = read(fc, "contradicts", "variant", "Conclusión: Falso");
    expect(isStrong(r)).toBe(false);
    expect(assessEvidence(r)).toMatchObject({ correspondence: "afirmacion_similar", pertinence: "relacionada_insuficiente" });
  });
  it("la misma afirmación sí cuenta y se marca como tal", () => {
    const r = read(fc, "contradicts", "same", "Conclusión: Falso");
    expect(isStrong(r)).toBe(true);
    expect(assessEvidence(r)).toMatchObject({ correspondence: "misma_afirmacion", pertinence: "contradice" });
  });
  it("una fuente que no trata de la afirmación es irrelevante", () => {
    expect(assessEvidence(read(ev("news", "Récord de turistas en el embalse"), "neutral", "different", null)).pertinence).toBe("irrelevante");
  });
});

describe("Coherencia interna", () => {
  const base = (o: Partial<JointView>): JointView => ({
    label: "supported", title: "", case: 1, case_text: "", engines: "coinciden", engines_text: RELATION_TEXT.coincidencia, argument: [], determinant: [],
    unknowns: [], recommendations: [], alternatives: [], extraordinary: false, abstained: false, provisional: false, confidence: "media",
    relation: { state: "coincidencia", text: RELATION_TEXT.coincidencia }, confidence_basis: [], ...o,
  });
  it("«confirmada» sin pruebas a favor se corrige a «sin evidencias suficientes»", () => {
    const j = base({});
    expect(enforceConsistency({ joint: j, readings: [], docRule: 9, scienceBacked: false }).fixes).toContain("supported_without_evidence");
    expect(j).toMatchObject({ label: "unproven", confidence: "baja", abstained: true });
  });
  it("«desmentida» sin pruebas en contra se corrige (la ausencia de pruebas no demuestra falsedad)", () => {
    const j = base({ label: "refuted" });
    enforceConsistency({ joint: j, readings: [], docRule: 10, scienceBacked: false });
    expect(j.label).toBe("unproven");
  });
  it("el texto de la relación entre motores siempre sale de su estado", () => {
    const j = base({ engines: "discrepan", engines_text: RELATION_TEXT.coincidencia, label: "unproven", abstained: true, confidence: "baja" });
    enforceConsistency({ joint: j, readings: [], docRule: 11, scienceBacked: false });
    expect(j.relation).toEqual({ state: "desacuerdo", text: RELATION_TEXT.desacuerdo });
    expect(j.engines_text).toBe(RELATION_TEXT.desacuerdo);
  });
});

describe("Veredictos con criterio", () => {
  const v = (o: Partial<Parameters<typeof plainVerdict>[0]>) => plainVerdict({ label: "misleading", provisional: true, refutedBy: "other", extraordinary: false, sensitive: false, ...o }).word;
  it("matiz del verificador: mayoritariamente cierto, parcialmente cierto o engañoso", () => {
    expect(ratingNuance("Mostly True")).toBe("mostly_true");
    expect(ratingNuance("Verdad a medias")).toBe("half_true");
    expect(v({ nuance: "mostly_true" })).toBe("Mayoritariamente cierto");
    expect(v({ nuance: "half_true" })).toBe("Parcialmente cierto");
    expect(v({})).toBe("Engañoso");
  });
  it("«no verificable» (faltan datos esenciales) frente a «no verificado» (sin evidencias)", () => {
    expect(v({ label: "unverifiable" })).toBe("No verificable");
    expect(v({ label: "unproven" })).toBe("No verificado");
    expect(v({ label: "refuted", refutedBy: "reference" })).toBe("Falso");
  });
});
