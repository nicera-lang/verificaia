/**
 * v2.5: veredicto en lenguaje claro, uso determinista de las verificaciones
 * publicadas, idiomas, promesas absolutas de salud, conocimiento establecido
 * y relevancia del contexto. Casos inspirados en la batería del 19/12/2026.
 */
import { describe, expect, it } from "vitest";
import { DemoLlm, type Llm } from "../src/core/llm";
import { assess, extract, type Deps } from "../src/core/pipeline";
import { plainVerdict } from "../src/core/verdict";
import { decideFactcheck, ratingPolarity, overlap } from "../src/core/factcheck-match";
import { detectLanguage } from "../src/core/language";
import type { Claim, Evidence, LlmPlausibility } from "../src/core/schemas";
import { noHeadline, plaus } from "./helpers/plaus";

const claim = (text: string, over: Partial<Claim> = {}): Claim => ({
  id: "c1", claim_text: text, normalized_claim: text, claim_type: "factual", temporal_scope: null, geographic_scope: "ES", checkworthy: 0.8, span: [0, text.length], ...over,
});
type Route = (url: string) => Response | null;
const fetchOf = (...routes: Route[]) => (async (input: RequestInfo | URL) => {
  const url = String(input instanceof Request ? input.url : input);
  for (const r of routes) { const res = r(url); if (res) return res; }
  return new Response("{}", { status: 404 });
}) as typeof fetch;
const gdelt: Route = (u) => (u.startsWith("https://api.gdeltproject.org/") ? Response.json({ articles: [] }) : null);
const gdeltDown: Route = (u) => (u.startsWith("https://api.gdeltproject.org/") ? new Response("busy", { status: 503 }) : null);
const wiki = (title: string, extract: string): Route => (u) => (u.startsWith("https://es.wikipedia.org/")
  ? Response.json({ query: { pages: [{ pageid: 7, title, extract, fullurl: `https://es.wikipedia.org/wiki/${encodeURIComponent(title)}`, index: 1 }] } }) : null);
const factcheckApi = (claims: unknown[]): Route => (u) => (u.startsWith("https://factchecktools.googleapis.com/") ? Response.json({ claims }) : null);

function fakeLlm(p: Partial<LlmPlausibility>, read: "none" | "variant-no-quote" | "wiki-supports" = "none"): Llm {
  const demo = new DemoLlm();
  return {
    name: "fake",
    extractClaims: demo.extractClaims.bind(demo),
    toEnglishQuery: async () => null,
    assessPlausibility: async () => plaus(p),
    checkHeadline: noHeadline,
    readEvidence: async (_c, ev) => ({
      readings: ev.map((e) => {
        if (read === "variant-no-quote" && e.kind === "factcheck") return { evidence_id: e.id, stance: "contradicts" as const, quote: "una frase que no está en el fragmento", same_claim: "variant" as const, confidence: 0.8 };
        if (read === "wiki-supports" && e.kind === "reference") return { evidence_id: e.id, stance: "supports" as const, quote: e.fragment.slice(0, 60), same_claim: "same" as const, confidence: 0.9 };
        return { evidence_id: e.id, stance: "neutral" as const, quote: null, same_claim: "different" as const, confidence: 0.4 };
      }),
    }),
    judge: async () => ({ label: "insufficient" as const, rationale: "", cited_evidence_ids: [], confidence: 0.4, what_would_change: "" }),
  };
}
const live = (llm: Llm, fetchImpl: typeof fetch, extra: Partial<Deps> = {}): Deps => ({ llm, fetchImpl, mode: "live", maxClaims: 8, ...extra });

const fcEvidence = (reviewed: string, rating: string, title = reviewed): Evidence => ({
  id: "fc_1", kind: "factcheck", source_name: "Maldita.es", url: "https://maldita.es/x", title, published_at: "2025-10-29",
  retrieved_at: "2026-12-19", fragment: `Afirmación revisada: "${reviewed}". Conclusión: ${rating}.`, rating, data: null,
});

describe("Veredicto en lenguaje claro", () => {
  it("desmentido por verificadores → Bulo; por datos oficiales → Falso", () => {
    expect(plainVerdict({ label: "refuted", provisional: false, refutedBy: "factcheck", extraordinary: false, sensitive: false })).toMatchObject({ word: "Bulo", scale: 0, tone: "danger" });
    expect(plainVerdict({ label: "refuted", provisional: false, refutedBy: "statistic", extraordinary: false, sensitive: false }).word).toBe("Falso");
  });
  it("sin pruebas → No verificado (nunca «desinformación» ni «falso»), con consejo de no compartir", () => {
    for (const label of ["unproven", "insufficient", "unverifiable"] as const) {
      const v = plainVerdict({ label, provisional: true, refutedBy: "other", extraordinary: false, sensitive: false });
      expect(v.word).toBe(label === "unverifiable" ? "No verificable" : "No verificado");
      expect(v.sentence).toMatch(/\*\*No verifica(do|ble)\*\*/);
      expect(v.sentence.toLowerCase()).not.toMatch(/desinformaci|falso|bulo/);
      expect(v.advice).toMatch(/No lo compartas/);
    }
  });
  it("engañoso, verdadero, opinión, predicción y humor", () => {
    const v = (label: Parameters<typeof plainVerdict>[0]["label"]) => plainVerdict({ label, provisional: false, refutedBy: "other", extraordinary: false, sensitive: false }).word;
    expect([v("misleading"), v("outdated"), v("supported"), v("opinion"), v("prediction"), v("satire"), v("disputed")])
      .toEqual(["Engañoso", "Engañoso", "Verdadero", "Opinión", "Predicción", "Humor", "En disputa"]);
  });
});

describe("Verificaciones publicadas: conclusión del verificador sin depender de la cita de la IA", () => {
  it("interpreta conclusiones en varios idiomas", () => {
    expect(["FALSO", "Falso", "False", "Pants on Fire", "Bulo", "Fake", "Creado con IA"].map(ratingPolarity)).toEqual(Array(7).fill("false"));
    expect(["Engañoso", "Missing context", "Half true", "Exagerado"].map(ratingPolarity)).toEqual(Array(4).fill("misleading"));
    expect(ratingPolarity("Verdadero")).toBe("true");
    expect(ratingPolarity("Sin conclusión")).toBeNull();
  });
  it("misma afirmación (caso Jamaica) → contradice con la conclusión literal", () => {
    const c = "Dos tiburones nadan en las calles de Jamaica durante el huracán Melissa";
    const d = decideFactcheck(c, c, fcEvidence("Dos tiburones nadan en las calles de Jamaica durante el huracán Melissa", "FALSO"), "variant");
    expect(d).toMatchObject({ stance: "contradicts", polarity: "false", quote: "Conclusión: FALSO" });
  });
  it("otro vídeo distinto (tiburón en una piscina) no se aplica", () => {
    const c = "Dos tiburones nadan en las calles de Jamaica durante el huracán Melissa";
    expect(decideFactcheck(c, c, fcEvidence("Un tiburón nada en la piscina de un hotel", "Falso"), "variant")).toBeNull();
  });
  it("si una frase niega y la otra no, no se decide (evita invertir el sentido)", () => {
    const c = "Las vacunas contra la COVID-19 no contienen microchips";
    expect(decideFactcheck(c, c, fcEvidence("Las vacunas contra la COVID-19 contienen microchips", "Falso"), "same")).toBeNull();
  });
  it("de extremo a extremo: Jamaica pasa a «Bulo» aunque la IA no copie una cita válida", async () => {
    const text = "Dos tiburones nadan en las calles de Jamaica durante el huracán Melissa";
    const r = await assess({ claim: claim(text), country: "ES" }, live(fakeLlm({ category: "extraordinary" }, "variant-no-quote"),
      fetchOf(gdelt, factcheckApi([{ text, claimReview: [{ publisher: { name: "Maldita.es" }, url: "https://maldita.es/buloteca/claim/x", title: text, reviewDate: "2025-10-29", textualRating: "FALSO" }] }])),
      { factcheckKey: "test" }));
    expect(r.engines.documentary.label).toBe("refuted");
    expect(r.final.verdict).toMatchObject({ word: "Bulo", tone: "danger" });
    expect(r.evidence.find((e) => e.kind === "factcheck")).toMatchObject({ quote_valid: true, stance: "contradicts" });
  });
  it("la búsqueda de verificaciones usa la frase y sus palabras clave", async () => {
    const urls: string[] = [];
    const f = (async (input: RequestInfo | URL) => { const u = String(input); urls.push(u); return u.includes("factchecktools") ? Response.json({ claims: [] }) : Response.json({ articles: [] }); }) as typeof fetch;
    await assess({ claim: claim("Un tiburón nada por una autopista inundada de Houston tras el huracán Harvey") , country: "ES" }, live(fakeLlm({ category: "extraordinary" }), f, { factcheckKey: "k" }));
    const fc = urls.filter((u) => u.includes("factchecktools"));
    expect(fc.length).toBeGreaterThanOrEqual(2);
    expect(fc.some((u) => !u.includes("languageCode"))).toBe(true);
  });
});

describe("Sentido común: salvaguardas fijas", () => {
  it("una promesa absoluta de salud no pasa por «compatible» (caso 16)", async () => {
    const r = await assess({ claim: claim("Comer brócoli a diario elimina el riesgo de cáncer.", { claim_type: "causal" }), country: "ES" },
      live(fakeLlm({ category: "compatible", confidence: 0.8 }), fetchOf(gdelt)));
    expect(r.engines.common_sense.category).toBe("contradicts_established");
    expect(r.engines.common_sense.contradictions.join(" ")).toMatch(/promesas absolutas/);
    expect(r.final.verdict.word).toBe("No verificado");
    expect(r.final.label).not.toBe("refuted");
  });
  it("conocimiento establecido: el Motor 2 lo documenta con una obra de referencia (regla 15) → Verdadero provisional", async () => {
    const r = await assess({ claim: claim("Los pulpos tienen tres corazones y la sangre azul."), country: "ES" },
      live(fakeLlm({ category: "compatible", confidence: 0.9, context_topic_es: "pulpo anatomía" }, "wiki-supports"),
        fetchOf(gdelt, wiki("Octopoda", "Los pulpos tienen tres corazones y sangre azul debido a la hemocianina, una proteína con cobre."))));
    expect(r.rules.rule).toBe(15);
    expect(r.engines.joint.case).toBe(8);
    expect(r.final.verdict).toMatchObject({ word: "Verdadero", provisional: true });
    expect(r.evidence.find((e) => e.kind === "reference" && e.engine === "documental")).toMatchObject({ pertinence: "respaldo_provisional", correspondence: "misma_afirmacion" });
  });
  it("el contexto de Wikipedia que no trata del asunto se descarta («Pulpo a la gallega»)", async () => {
    const r = await assess({ claim: claim("Los pulpos tienen tres corazones y la sangre azul."), country: "ES" },
      live(fakeLlm({ category: "compatible", confidence: 0.9, context_topic_es: "corazón" }),
        fetchOf(gdelt, wiki("Pulpo a la gallega", "El pulpo a la gallega es un plato típico de Galicia que se sirve con pimentón y aceite de oliva."))));
    expect(r.engines.common_sense.context).toHaveLength(0);
    expect(r.engines.joint.case).toBe(4);
  });
  it("sin pruebas documentales, una anomalía no se rotula como «discrepan»", async () => {
    const r = await assess({ claim: claim("Han aparecido delfines en el río Guadiana a su paso por Badajoz."), country: "ES" }, live(fakeLlm({ category: "extraordinary" }), fetchOf(gdelt)));
    expect(r.engines.joint).toMatchObject({ case: 2, engines: "sin_contraste" });
  });
  it("si GDELT falla, se registra el motivo técnico", async () => {
    const r = await assess({ claim: claim("Han aparecido delfines en el río Guadiana a su paso por Badajoz."), country: "ES" }, live(fakeLlm({ category: "extraordinary" }), fetchOf(gdeltDown)));
    const c = r.engines.documentary.checks.find((x) => x.service.includes("GDELT"));
    expect(c).toMatchObject({ status: "error" });
    expect(c?.detail).toMatch(/Motivo: gdelt: HTTP 503/);
  });
});

describe("Textos en otros idiomas", () => {
  it("detecta el idioma", () => {
    expect(detectLanguage("The government announced that the new law will be approved by the parliament next week.").code).toBe("en");
    expect(detectLanguage("O governo anunciou que a nova lei será aprovada pelo parlamento na próxima semana, segundo a imprensa.").code).toBe("pt");
    expect(detectLanguage("Le gouvernement a annoncé que la nouvelle loi sera approuvée par le parlement la semaine prochaine.").code).toBe("fr");
    expect(detectLanguage("El Gobierno ha anunciado que la nueva ley será aprobada por el Parlamento la próxima semana.").code).toBe("es");
  });
  it("avisa de la traducción y conserva la cita literal en su idioma", async () => {
    const text = "Two sharks were filmed swimming in the streets of Kingston during Hurricane Melissa. The video was shared by thousands of people.";
    const r = await extract({ text, country: "ES", personal_data_ack: true } as never, { llm: new DemoLlm(), fetchImpl: fetch, mode: "demo", maxClaims: 8 });
    expect(r.language).toMatchObject({ code: "en", confident: true });
    expect(r.limitations.join(" ")).toMatch(/está en inglés/);
    expect(r.claims[0]!.claim_text).toContain("Two sharks");
  });
  it("las palabras clave se comparan entre idiomas sin tildes", () => {
    expect(overlap("Huracán Melissa Jamaica tiburones", "huracan melissa jamaica tiburones calles").shared).toBe(4);
  });
});
