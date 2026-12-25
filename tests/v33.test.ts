/**
 * 3.3 · Optimización de precisión y fiabilidad. Pruebas DETERMINISTAS (sin IA
 * real ni fuentes externas): la IA y las fuentes están simuladas. Comprueban la
 * lógica de correspondencia, clasificación de fuentes, independencia,
 * comparabilidad estadística, nivel de evidencia, motores y explicación.
 * Ninguna respuesta está fijada para una noticia concreta: los textos son de
 * ejemplo y cada prueba cubre un tipo de error.
 */
import { describe, expect, it } from "vitest";
import { DemoLlm, type Llm } from "../src/core/llm";
import { assess, type Deps } from "../src/core/pipeline";
import { compareProposition, isNegative, negationCount, quantities } from "../src/core/proposition";
import { decideFactcheck, factcheckDifferences } from "../src/core/factcheck-match";
import { assessSource, usableAsProof } from "../src/core/reliability";
import { isReferenceBacking, isStrong, judgeByRules, type ReadEvidence } from "../src/core/rules";
import { assessEvidence } from "../src/core/engines";
import { baseDomain, originGroups, agencyOf } from "../src/core/origins";
import { CATALOG, comparabilityIssues, extractPeriods } from "../src/core/statistics";
import { claimPurpose, designFits } from "../src/core/evidence-purpose";
import { buildExplain3 } from "../src/core/explain";
import { withBasis } from "../src/core/verdict";
import type { Claim, Evidence } from "../src/core/schemas";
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
  evidence: e, stance: "contradicts", quote: `Conclusión: ${e.rating}`, quote_valid: true, same_claim: "same", confidence: 0.95, stat: null, ...over,
});
const series = (key: string) => CATALOG.find((s) => s.key === key)!;

describe("§1 · correspondencia de proposiciones", () => {
  it("cuenta negaciones: simple, doble y concordancia negativa", () => {
    expect(negationCount("Las vacunas no contienen chips")).toBe(1);
    expect(isNegative("No es cierto que las vacunas no funcionen")).toBe(false); // doble negación: afirma
    expect(isNegative("El fármaco no tiene ningún efecto")).toBe(true); // «ningún» concuerda, no suma
    expect(isNegative("Ningún estudio lo demuestra")).toBe(true);
    expect(isNegative("No come carne ni pescado")).toBe(true);
    expect(isNegative("Las vacunas funcionan")).toBe(false);
  });
  it("misma proposición: sin diferencias", () => {
    expect(compareProposition("Las vacunas contra la COVID-19 contienen microchips", "Las vacunas de la COVID-19 contienen microchips")).toEqual([]);
  });
  it("negación frente a afirmación: diferencia de polaridad", () => {
    expect(compareProposition("Las vacunas no contienen microchips", "Las vacunas contienen microchips").map((d) => d.kind)).toContain("polaridad");
  });
  it("la doble negación equivale a la afirmación", () => {
    expect(compareProposition("No es cierto que las vacunas no funcionen", "Las vacunas funcionan").map((d) => d.kind)).not.toContain("polaridad");
  });
  it("cantidades, unidades, fechas y lugares distintos", () => {
    expect(compareProposition("El paro bajó un 2 % en 2025", "El paro bajó un 5 % en 2025").map((d) => d.kind)).toContain("cantidad");
    expect(compareProposition("La inflación subió 2 puntos", "La inflación subió un 2 %").map((d) => d.kind)).toContain("unidad");
    expect(compareProposition("Se cerraron 300 colegios en 2024", "Se cerraron 300 colegios en 2021").map((d) => d.kind)).toContain("fecha");
    expect(compareProposition("Cerraron 300 colegios en Andalucía", "Cerraron 300 colegios en Cataluña").map((d) => d.kind)).toContain("lugar");
    expect(quantities("4,5 millones de personas")[0]?.value).toBe(4_500_000);
  });
  it("condiciones y modalidad: una posibilidad no es una afirmación categórica", () => {
    expect(compareProposition("El 5G puede causar cáncer", "El 5G causa cáncer").map((d) => d.kind)).toContain("modalidad");
    expect(compareProposition("Solo los vacunados pueden viajar", "Los vacunados pueden viajar").map((d) => d.kind)).toContain("condicion");
  });
  it("una verificación de otro año u otra cifra no decide: es contexto", () => {
    const c = "El Gobierno cerró 300 colegios rurales en 2024";
    expect(decideFactcheck(c, c, fc("El Gobierno cerró 300 colegios rurales en 2021"), "same")).toBeNull();
    expect(decideFactcheck(c, c, fc("El Gobierno cerró 500 colegios rurales en 2024"), "same")).toBeNull();
    expect(decideFactcheck(c, c, fc("El Gobierno cerró 300 colegios rurales en 2024"), "same")).toMatchObject({ stance: "contradicts" });
  });
  it("coincidencia parcial: se registra la diferencia y la verificación no es prueba sólida", () => {
    const c = "El Gobierno cerró 300 colegios rurales en 2024";
    const e = fc("El Gobierno cerró 300 colegios rurales en 2021");
    const diffs = factcheckDifferences(c, c, e);
    expect(diffs.map((d) => d.kind)).toEqual(["fecha"]);
    expect(isStrong(read(e, { mismatch: diffs.map((d) => d.detail) }))).toBe(false);
  });
  it("un titular de desmentido («No, …») no se penaliza por su polaridad, pero sí por la fecha", () => {
    const head = ev({ kind: "factcheck", source_name: "Newtral", url: "https://newtral.es/x", title: "No, el Gobierno no cerró 300 colegios rurales en 2021", fragment: 'Titular de la verificación: "No, el Gobierno no cerró 300 colegios rurales en 2021". Conclusión: Falso (según el titular)', rating: "Falso (según el titular)" });
    expect(factcheckDifferences("El Gobierno cerró 300 colegios rurales en 2021", "", head)).toEqual([]);
    expect(factcheckDifferences("El Gobierno cerró 300 colegios rurales en 2024", "", head).map((d) => d.kind)).toEqual(["fecha"]);
  });
});

describe("§2–3 · fiabilidad, calidad y correspondencia por separado", () => {
  it("una fuente no evaluada nunca es prueba concluyente, aunque diga lo mismo", () => {
    const e = fc("Las antenas 5G propagan virus", "Falso", { url: "https://verificador-nuevo.example.net/x", source_name: "Verificador nuevo" });
    expect(assessSource(e).level).toBe("no_evaluada");
    expect(isStrong(read(e))).toBe(false);
    const out = judgeByRules(claim("Las antenas 5G propagan virus"), [read(e)], { factcheck_ok: true, statistics_applicable: false, statistics_ok: false });
    expect(out.label).not.toBe("refuted");
    expect(out.reasons.join(" ")).toContain("no evaluada");
  });
  it("«dudosa» exige un motivo concreto (sin https, retractada)", () => {
    expect(assessSource(fc("x", "Falso", { url: "http://maldita.es/x" })).level).toBe("dudosa");
    expect(assessSource(ev({ kind: "scientific", url: "https://pubmed.ncbi.nlm.nih.gov/1/", pub_types: ["Retracted Publication"] })).level).toBe("dudosa");
  });
  it("Wikipedia: contexto o respaldo provisional, nunca «demuestra», y la base lo dice", () => {
    const wiki = ev({ kind: "reference", source_name: "Wikipedia", url: "https://es.wikipedia.org/wiki/Pulpo", title: "Pulpo", fragment: "Los pulpos tienen tres corazones." });
    const r = read(wiki, { stance: "supports", quote: "Los pulpos tienen tres corazones.", confidence: 0.9 });
    expect(isStrong(r)).toBe(false);
    expect(isReferenceBacking(r)).toBe(true);
    expect(assessEvidence(r).pertinence).toBe("respaldo_provisional");
    const v = withBasis({ key: "verdadero", word: "Verdadero", provisional: true } as never, { source_name: "Wikipedia", url: wiki.url, published_at: null, kind: "reference" });
    expect(v.basis?.text).toContain("sin verificación primaria");
  });
  it("un estudio de bajo nivel es fuente fiable pero no prueba", () => {
    const e = ev({ kind: "scientific", source_name: "PubMed", url: "https://pubmed.ncbi.nlm.nih.gov/2/", pub_types: ["Case Reports"] });
    expect(assessSource(e).level).toBe("fiable");
    expect(usableAsProof(e)).toBe(false);
  });
});

describe("§4 · orígenes: sindicación y fuentes independientes", () => {
  it("la misma nota de agencia en dos medios distintos cuenta como un origen", () => {
    const a = ev({ url: "https://diario-uno.es/a", source_name: "Diario Uno", title: "El Congreso aprueba la ley de vivienda", fragment: "MADRID, 20 dic. (EUROPA PRESS) - El Congreso ha aprobado hoy..." });
    const b = ev({ url: "https://diario-dos.es/b", source_name: "Diario Dos", title: "Luz verde del Parlamento a la nueva norma de alquileres", fragment: "El pleno votó a favor según informa Europa Press." });
    expect(agencyOf(a.fragment)).toBe("Europa Press");
    expect(originGroups([a, b])).toHaveLength(1);
  });
  it("subdominios del mismo medio son el mismo origen", () => {
    expect(baseDomain("https://verifica.efe.com/x")).toBe("efe.com");
    expect(baseDomain("https://www.bbc.co.uk/news")).toBe("bbc.co.uk");
    expect(originGroups([ev({ url: "https://verifica.efe.com/x", source_name: "EFE Verifica" }), ev({ url: "https://efe.com/y", source_name: "EFE", title: "otro" })])).toHaveLength(1);
  });
  it("dos investigaciones propias de medios distintos cuentan aparte", () => {
    const a = ev({ url: "https://diario-uno.es/a", source_name: "Diario Uno", title: "Investigación: así se reparten los contratos del hospital", fragment: "Este periódico ha revisado 300 expedientes durante seis meses de trabajo propio." });
    const b = ev({ url: "https://diario-dos.es/b", source_name: "Diario Dos", title: "Los vecinos denuncian retrasos en las obras del centro de salud", fragment: "Varios vecinos explican a esta redacción que las obras acumulan dos años de retraso." });
    expect(originGroups([a, b])).toHaveLength(2);
  });
  it("dos verificadores que revisan el mismo bulo NO se agrupan por la plantilla del fragmento", () => {
    const a = fc("Las vacunas contienen grafeno", "Falso", { id: "a", url: "https://maldita.es/a", source_name: "Maldita.es" });
    const b = fc("Las vacunas contienen grafeno", "Falso", { id: "b", url: "https://newtral.es/b", source_name: "Newtral", title: "Vacunas y grafeno: no hay pruebas" });
    expect(originGroups([a, b])).toHaveLength(2);
  });
});

describe("§5 · comparabilidad estadística", () => {
  const p = (t: string) => extractPeriods(t).target;
  it("un territorio, una población o una definición distintos no son comparables", () => {
    const t1 = "En Andalucía la tasa de paro del tercer trimestre de 2026 fue del 10,2 %";
    expect(comparabilityIssues(t1, series("unemployment_quarterly_ine"), p(t1)).join(" ")).toContain("territorio");
    const t2 = "La tasa de paro de las mujeres fue del 11 % en 2025";
    expect(comparabilityIssues(t2, series("unemployment"), p(t2)).join(" ")).toContain("mujeres");
    const t3 = "El paro registrado bajó al 10 % en 2025";
    expect(comparabilityIssues(t3, series("unemployment"), p(t3)).join(" ")).toContain("paro registrado");
    const t4 = "La inflación de los alimentos fue del 4 % en noviembre de 2026";
    expect(comparabilityIssues(t4, series("inflation_monthly_ine"), p(t4)).join(" ")).toContain("componente");
  });
  it("un mes frente a un dato anual no es comparable; el grupo de edad equivalente sí", () => {
    const t = "En marzo de 2025 la deuda pública era del 105 % del PIB";
    expect(comparabilityIssues(t, series("public_debt"), p(t)).join(" ")).toContain("anual");
    const y = "El paro de los menores de 25 años fue del 25 % en 2025";
    expect(comparabilityIssues(y, series("youth_unemployment"), p(y))).toEqual([]);
    const ok = "La tasa de paro fue del 10,4 % en 2025";
    expect(comparabilityIssues(ok, series("unemployment"), p(ok))).toEqual([]);
  });
});

describe("§6 · nivel de evidencia según lo que se quiere probar", () => {
  it("clasifica el propósito de la afirmación", () => {
    expect(claimPurpose("La vitamina C cura el resfriado")).toBe("eficacia");
    expect(claimPurpose("El aspartamo provoca cáncer")).toBe("efecto_adverso");
    expect(claimPurpose("El 40 % de los adolescentes sufre ansiedad")).toBe("frecuencia");
    expect(claimPurpose("Se han detectado casos de gripe aviar en vacas")).toBe("existencia");
  });
  it("un ensayo sirve para la eficacia, pero no para una frecuencia", () => {
    expect(designFits("eficacia", ["Randomized Controlled Trial"]).fit).toBe(true);
    expect(designFits("frecuencia", ["Randomized Controlled Trial"]).fit).toBe(false);
    expect(designFits("existencia", ["Case Reports"]).note).toContain("no con qué frecuencia");
  });
  it("un estudio que no sirve para el propósito no es prueba sólida", () => {
    const e = ev({ kind: "scientific", source_name: "PubMed", url: "https://pubmed.ncbi.nlm.nih.gov/3/", pub_types: ["Randomized Controlled Trial"] });
    const r = read(e, { stance: "supports", quote: "texto" });
    expect(isStrong(r)).toBe(true);
    expect(isStrong({ ...r, design_fit: designFits("frecuencia", e.pub_types) })).toBe(false);
  });
});

/* ---------- §7 · motores (de extremo a extremo, IA simulada) ---------- */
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
const live = (llm: Llm): Deps => ({ llm, fetchImpl: nothing, mode: "live", maxClaims: 8 });

describe("§7 · motores independientes: lo plausible no es verdadero; abstenerse no es falso", () => {
  it("plausible según el sentido común y sin documentos → nunca «Verdadero»", async () => {
    const r = await assess({ claim: claim("El ayuntamiento de Badajoz abrió una biblioteca nueva en el barrio de San Roque"), country: "ES" }, live(fakeLlm("compatible", 0.95)));
    expect(r.final.label).not.toBe("supported");
    expect(r.final.verdict.key).not.toBe("verdadero");
  });
  it("muy improbable sin artículos que lo respalden y sin documentos → nunca «Falso»", async () => {
    const r = await assess({ claim: claim("Un vecino de Mérida vio un cocodrilo en el río Guadiana"), country: "ES" }, live(fakeLlm("extraordinary", 0.95)));
    expect(r.final.label).not.toBe("refuted");
    expect(["bulo", "falso"]).not.toContain(r.final.verdict.key);
  });
  it("el resultado lleva la explicación en tres preguntas, sin presentar contexto como respaldo", async () => {
    const r = await assess({ claim: claim("Un vecino de Mérida vio un cocodrilo en el río Guadiana"), country: "ES" }, live(fakeLlm("extraordinary")));
    expect(r.explain3.evidence).toContain("Ninguna fuente sostiene");
    expect(r.explain3.unproven).toContain("no significa falso");
  });
});

describe("§8 · explicación en tres preguntas", () => {
  it("opinión: no se presenta como comprobada", () => {
    const x = buildExplain3({ claim: claim("Creo que el turrón blando es el mejor"), readings: [], label: "opinion", provisional: false, nonFactual: true, headlineOnly: false });
    expect(x.checked).toContain("Nada como hecho");
  });
  it("con una verificación de la misma afirmación: la nombra como prueba directa", () => {
    const e = fc("Las vacunas contienen grafeno");
    const x = buildExplain3({ claim: claim("Las vacunas contienen grafeno"), readings: [read(e, { claim_part: "Las vacunas contienen grafeno" })], label: "refuted", provisional: false, nonFactual: false, headlineOnly: false });
    expect(x.evidence).toContain("prueba directa");
    expect(x.checked).toContain("Las vacunas contienen grafeno");
  });
  it("coincidencia parcial: dice qué difiere y qué queda sin demostrar", () => {
    const e = fc("El Gobierno cerró 300 colegios rurales en 2021");
    const r = read(e, { stance: "neutral", same_claim: "variant", mismatch: ["Periodos distintos: 2024 frente a 2021."] });
    const x = buildExplain3({ claim: claim("El Gobierno cerró 300 colegios rurales en 2024"), readings: [r], label: "unproven", provisional: true, nonFactual: false, headlineOnly: false });
    expect(x.evidence).toContain("solo como contexto");
    expect(x.unproven).toContain("parecida, pero no idéntica");
  });
});
