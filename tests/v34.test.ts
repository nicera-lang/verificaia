/**
 * 3.4 (rama mejora/auditoria-integral) · Auditoría integral. Pruebas DETERMINISTAS:
 * la IA y las fuentes están simuladas; comprueban la lógica, no la calidad de un
 * modelo real. Los textos son de ejemplo y cada prueba cubre un TIPO de error;
 * ninguna fija la respuesta de una noticia concreta.
 */
import { describe, expect, it } from "vitest";
import { DemoLlm, type Llm } from "../src/core/llm";
import { applyEvidenceGuards, assess, extract, questionType, type Deps } from "../src/core/pipeline";
import { compareProposition, matchLevel, names } from "../src/core/proposition";
import { decideFactcheck, factcheckMatch } from "../src/core/factcheck-match";
import { isStrong, isReferenceBacking, judgeByRules, type ReadEvidence } from "../src/core/rules";
import { assessEvidence } from "../src/core/engines";
import { isConcreteEvent } from "../src/core/evidence-purpose";
import { assessSource, usableAsProof } from "../src/core/reliability";
import { buildExplain3 } from "../src/core/explain";
import type { Claim, Evidence, LlmExtraction } from "../src/core/schemas";
import { noHeadline, plaus } from "./helpers/plaus";

const claim = (text: string, over: Partial<Claim> = {}): Claim => ({
  id: "c1", claim_text: text, normalized_claim: text, claim_type: "factual", temporal_scope: null, geographic_scope: "ES", checkworthy: 0.9, span: [0, text.length], ...over,
});
const fc = (reviewed: string, rating = "Falso", over: Partial<Evidence> = {}): Evidence => ({
  id: "fc1", kind: "factcheck", source_name: "Maldita.es", url: "https://maldita.es/x", title: reviewed, published_at: "2026-11-01",
  retrieved_at: "2026-12-23T00:00:00Z", fragment: `Afirmación revisada: "${reviewed}". Conclusión: ${rating}.`, rating, data: null, ...over,
});
const ev = (over: Partial<Evidence>): Evidence => ({
  id: "e1", kind: "news", source_name: "Medio", url: "https://medio-a.es/x", title: "t", published_at: "2026-12-01",
  retrieved_at: "2026-12-23T00:00:00Z", fragment: "texto", rating: null, data: null, ...over,
});
const read = (e: Evidence, over: Partial<ReadEvidence> = {}): ReadEvidence => ({
  evidence: e, stance: "supports", quote: "texto", quote_valid: true, same_claim: "same", confidence: 0.95, stat: null, ...over,
});
const kinds = (a: string, b: string) => compareProposition(a, b).map((d) => d.kind);
const level = (c: string, rev: string) => factcheckMatch(c, c, fc(rev)).level;

describe("§12.1 · correspondencia semántica", () => {
  it("ejemplo del prompt: tiburón en costas españolas frente a australianas → otro hecho", () => {
    expect(level("Se ha detectado una nueva especie de tiburón en las costas españolas", "Se ha detectado una nueva especie de tiburón en las costas australianas")).toBe("incorrecta");
  });
  it("ejemplo del prompt: «reduce el riesgo» frente a «no ha demostrado reducir el riesgo» → contradicción detectada", () => {
    const k = kinds("El medicamento reduce el riesgo de desarrollar la enfermedad", "El medicamento no ha demostrado reducir el riesgo de desarrollar la enfermedad");
    expect(k).toContain("polaridad");
  });
  it("cambio de sujeto", () => {
    expect(kinds("Pedro Sánchez anunció la subida de las pensiones", "Alberto Feijóo anunció la subida de las pensiones")).toContain("sujeto");
    expect(names("Ayer Pedro Sánchez visitó Mérida")).toEqual(new Set(["pedro", "sanchez"])); // Mérida es un lugar, no un protagonista
  });
  it("cambio de lugar, fecha y cantidad → otro hecho", () => {
    expect(level("Cerraron 300 colegios rurales en Andalucía en 2024", "Cerraron 300 colegios rurales en Galicia en 2024")).toBe("incorrecta");
    expect(level("Cerraron 300 colegios rurales en Andalucía en 2024", "Cerraron 300 colegios rurales en Andalucía en 2022")).toBe("incorrecta");
    expect(level("Cerraron 300 colegios rurales en Andalucía en 2024", "Cerraron 120 colegios rurales en Andalucía en 2024")).toBe("incorrecta");
  });
  it("«aumenta un 20 %» frente a «aumenta hasta un 20 %»", () => {
    expect(kinds("El precio de la luz aumenta un 20 % este año", "El precio de la luz aumenta hasta un 20 % este año")).toContain("aproximacion");
  });
  it("cambio de modalidad: «puede suceder» frente a «ha sucedido» → coincidencia parcial", () => {
    expect(level("La vacuna puede provocar miocarditis en jóvenes", "La vacuna provoca miocarditis en jóvenes")).toBe("parcial");
  });
  it("negación y doble negación", () => {
    expect(level("Las vacunas no contienen microchips de grafeno", "Las vacunas contienen microchips de grafeno")).toBe("incorrecta");
    expect(kinds("No es cierto que el agua del grifo no sea potable", "El agua del grifo es potable")).not.toContain("polaridad");
  });
  it("cambio de alcance: «algunas personas» frente a «todas las personas»", () => {
    expect(kinds("Algunas personas vacunadas desarrollan fiebre alta", "Todas las personas vacunadas desarrollan fiebre alta")).toContain("alcance");
  });
  it("cambio de condiciones", () => {
    expect(kinds("El fármaco es seguro si se toma con comida", "El fármaco es seguro")).toContain("condicion");
  });
  it("«no hay pruebas» frente a «hay pruebas de que no»", () => {
    expect(kinds("No hay pruebas de que el wifi cause cáncer", "Está demostrado que no el wifi cause cáncer")).toContain("evidencia");
  });
  it("«un animal fue visto» frente a «se ha confirmado su presencia»", () => {
    expect(kinds("Un lince fue visto en el embalse de Alange", "Se ha confirmado la presencia del lince en el embalse de Alange")).toContain("confirmacion");
  });
  it("coincidencia temática sin correspondencia real", () => {
    expect(level("Las mascarillas reducen el oxígeno en sangre de los niños", "Las mascarillas son obligatorias en los hospitales")).toBe("tematica");
  });
  it("la misma afirmación sigue siendo exacta y decide", () => {
    const c = "Las vacunas contienen microchips de grafeno";
    expect(level(c, c)).toBe("exacta");
    expect(decideFactcheck(c, c, fc(c), "same")).toMatchObject({ stance: "contradicts" });
  });
  it("solo «exacta» y «sustancial» pueden ser respaldo directo", () => {
    for (const l of ["parcial", "tematica", "incorrecta"] as const) expect(isStrong(read(fc("x"), { stance: "contradicts", quote: "Conclusión: Falso", match_level: l }))).toBe(false);
    expect(matchLevel([], 0.8, 0.9, 5)).toBe("exacta");
    expect(matchLevel([], 0.6, 0.6, 4)).toBe("sustancial");
  });
});

describe("§12.2 · fuentes: fiabilidad, pertinencia y calidad probatoria por separado", () => {
  it("una fuente fiable pero irrelevante no prueba nada", () => {
    const r = read(ev({ kind: "statistic", source_name: "INE", url: "https://ine.es/x" }), { stance: "neutral", same_claim: "different" });
    expect(assessSource(r.evidence).level).toBe("fiable");
    expect(isStrong(r)).toBe(false);
    expect(assessEvidence(r).pertinence).not.toBe("demuestra");
  });
  it("una fuente no evaluada pertinente se muestra, pero no decide", () => {
    const e = fc("Los zumos detox eliminan toxinas", "Falso", { url: "https://verificador-local.example.net/x", source_name: "Verificador local" });
    expect(assessSource(e).level).toBe("no_evaluada");
    expect(judgeByRules(claim("Los zumos detox eliminan toxinas"), [read(e, { stance: "contradicts", quote: "Conclusión: Falso" })], { factcheck_ok: true, statistics_applicable: false, statistics_ok: false }).label).not.toBe("refuted");
  });
  it("una fuente dudosa con información coincidente no cuenta", () => {
    const e = fc("x", "Falso", { url: "http://maldita.es/x" });
    expect(usableAsProof(e)).toBe(false);
  });
  it("una enciclopedia aporta contexto pero no demuestra un acontecimiento concreto", () => {
    const wiki = ev({ kind: "reference", source_name: "Wikipedia", url: "https://es.wikipedia.org/wiki/Lince", title: "Lince ibérico", fragment: "El lince ibérico vive en Andalucía y Extremadura." });
    const r = read(wiki, { quote: "El lince ibérico vive en Andalucía y Extremadura.", design_fit: { fit: false, note: "x" } });
    expect(isReferenceBacking(r)).toBe(false);
    expect(isConcreteEvent("Ayer se vio un lince en el embalse de Alange", null)).toBe(true);
    expect(isConcreteEvent("Los pulpos tienen tres corazones", null)).toBe(false);
  });
  it("un artículo científico que respalda el fenómeno general no verifica el caso concreto", () => {
    const sci = ev({ kind: "scientific", source_name: "PubMed", url: "https://pubmed.ncbi.nlm.nih.gov/9/", pub_types: ["Systematic Review"], fragment: "White sharks occur in the Bay of Biscay." });
    const general = [read(sci)];
    applyEvidenceGuards(claim("Los tiburones blancos pueden llegar al golfo de Vizcaya"), general);
    expect(isStrong(general[0]!)).toBe(true);
    const concrete = [read(sci)];
    applyEvidenceGuards(claim("Ayer apareció un tiburón blanco en la playa de la Concha de San Sebastián"), concrete);
    expect(isStrong(concrete[0]!)).toBe(false);
    expect(concrete[0]!.design_fit?.note).toContain("acontecimiento concreto");
  });
  it("un titular sobre otro lugar no corrobora (regla de dos medios)", () => {
    const rs = [read(ev({ title: "Aparece un tiburón en una playa de Galicia" }), { quote: "Aparece un tiburón en una playa de Galicia" })];
    applyEvidenceGuards(claim("Aparece un tiburón en una playa de Cantabria"), rs);
    expect(rs[0]!.stance).toBe("neutral");
    expect(rs[0]!.match_level).toBe("incorrecta");
  });
});

/* ---------- §12.3 · razonamiento científico (IA simulada) ---------- */
const nothing = (async () => new Response("{}", { status: 404 })) as typeof fetch;
function fakeLlm(category: string, confidence = 0.8): Llm {
  const demo = new DemoLlm();
  return {
    name: "fake", extractClaims: demo.extractClaims.bind(demo), toEnglishQuery: async () => null,
    assessPlausibility: async () => plaus({ category: category as never, confidence }), checkHeadline: noHeadline,
    readEvidence: async (_c, evs) => ({ readings: evs.map((e) => ({ evidence_id: e.id, stance: "neutral" as const, quote: null, same_claim: "different" as const, confidence: 0.5 })) }),
    judge: async () => ({ label: "insufficient" as const, rationale: "", cited_evidence_ids: [], confidence: 0.4, what_would_change: "" }),
  };
}
const live = (llm: Llm, fetchImpl: typeof fetch = nothing): Deps => ({ llm, fetchImpl, mode: "live", maxClaims: 8 });

describe("§12.3 · razonamiento científico", () => {
  it("no descarta un fenómeno verdadero por parecer extraño (sin pruebas en contra, no es «Falso»)", async () => {
    const r = await assess({ claim: claim("Los pulpos tienen tres corazones y la sangre azul"), country: "ES" }, live(fakeLlm("extraordinary", 0.9)));
    expect(["refuted"]).not.toContain(r.final.label);
  });
  it("no confirma un acontecimiento concreto por ser científicamente posible", async () => {
    const r = await assess({ claim: claim("Ayer un rayo cayó sobre la catedral de Plasencia"), country: "ES" }, live(fakeLlm("compatible", 0.95)));
    expect(r.final.label).not.toBe("supported");
  });
  it("no confunde ausencia de evidencia con evidencia de ausencia (búsqueda sin resultados ≠ falso)", async () => {
    const r = await assess({ claim: claim("En el embalse de Alqueva vive una especie de pez todavía sin describir"), country: "ES" }, live(fakeLlm("plausible_unproven", 0.6)));
    expect(r.final.label).not.toBe("refuted");
    expect(r.explain3.unproven).toContain("no significa falso");
  });
  it("una búsqueda fallida se nombra como tal y no como «sin resultados»", () => {
    const out = judgeByRules(claim("Algo pasó"), [], { factcheck_ok: true, statistics_applicable: false, statistics_ok: false, failed: ["Prensa mundial (GDELT)"] });
    expect(out.rule).toBe(12);
    expect(out.reasons.join(" ")).toContain("Búsqueda fallida");
    const none = judgeByRules(claim("Algo pasó"), [], { factcheck_ok: true, statistics_applicable: false, statistics_ok: false });
    expect(none.reasons.join(" ")).toContain("Búsqueda sin resultados");
  });
});

describe("§10 · extracción fiel", () => {
  const llmWith = (claims: LlmExtraction["claims"]): Llm => ({ ...fakeLlm("compatible"), extractClaims: async () => ({ claims, language: "es" } as LlmExtraction) });
  const base = { claim_type: "factual" as const, temporal_scope: null, geographic_scope: null, checkworthy: 0.9 };
  it("si la reformulación pierde la negación o cambia la cifra, se usa la frase original", async () => {
    const text = "El Gobierno no subirá el IVA de los alimentos en 2027.";
    const r = await extract({ text, country: "ES", personal_data_ack: true }, live(llmWith([{ ...base, claim_text: text, normalized_claim: "El Gobierno subirá el IVA de los alimentos en 2027." }])));
    expect(r.claims[0]!.normalized_claim).toBe(text);
    expect(r.limitations.join(" ")).toContain("cambiaba el sentido");
  });
  it("una pregunta no se convierte en afirmación; «¿Sabías que…?» sí afirma", () => {
    expect(questionType("¿Las vacunas tienen chips?")).toBe("unverifiable");
    expect(questionType("¿Sabías que el 5G causa cáncer?")).toBeNull();
    expect(questionType("Las vacunas tienen chips.")).toBeNull();
  });
  it("no duplica afirmaciones equivalentes", async () => {
    const text = "Las vacunas contienen grafeno. Las vacunas contienen el grafeno.";
    const r = await extract({ text, country: "ES", personal_data_ack: true }, live(llmWith([
      { ...base, claim_text: "Las vacunas contienen grafeno.", normalized_claim: "Las vacunas contienen grafeno." },
      { ...base, claim_text: "Las vacunas contienen el grafeno.", normalized_claim: "Las vacunas contienen el grafeno." },
    ])));
    expect(r.claims).toHaveLength(1);
  });
});

describe("§9 · explicación", () => {
  it("explica por qué se emite el resultado y no habla de «varias fuentes» si comparten origen", () => {
    const a = fc("Las vacunas contienen grafeno", "Falso", { id: "a", url: "https://verifica.efe.com/a", source_name: "EFE Verifica" });
    const b = fc("Las vacunas contienen grafeno", "Falso", { id: "b", url: "https://efe.com/b", source_name: "EFE" });
    const x = buildExplain3({ claim: claim("Las vacunas contienen grafeno"), readings: [read(a, { stance: "contradicts", quote: "Conclusión: Falso" }), read(b, { stance: "contradicts", quote: "Conclusión: Falso" })], label: "refuted", provisional: false, nonFactual: false, headlineOnly: false });
    expect(x.why).toContain("no por falta de pruebas");
    expect(x.evidence).toContain("un mismo origen");
  });
});
