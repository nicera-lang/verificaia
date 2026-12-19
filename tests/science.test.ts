import { noHeadline, plaus } from "./helpers/plaus";
import { describe, expect, it } from "vitest";
import { parseOpenAlex, rebuildAbstract } from "../src/connectors/openalex";
import { DemoLlm, type Llm } from "../src/core/llm";
import { assess, type Deps } from "../src/core/pipeline";
import { judgeByRules, type ScienceCheck } from "../src/core/rules";
import type { Claim } from "../src/core/schemas";

const ABSTRACT = "Humans lack wings and the forelimb anatomy required for powered flight. Vertebrate wings evolved from forelimbs over millions of years in birds and bats.";
const invert = (text: string) => {
  const idx: Record<string, number[]> = {};
  text.split(" ").forEach((w, i) => (idx[w] ??= []).push(i));
  return idx;
};
const work = (id: string, over: Record<string, unknown> = {}) => ({
  id: `https://openalex.org/${id}`,
  doi: `https://doi.org/10.1000/${id}`,
  title: "Evolution of vertebrate flight",
  publication_year: 2019,
  type: "review",
  is_retracted: false,
  abstract_inverted_index: invert(ABSTRACT),
  primary_location: { source: { display_name: "Journal of Zoology", is_suspected_hijacked: false } },
  ...over,
});

describe("OpenAlex", () => {
  it("reconstruye el resumen y descarta trabajos sin resumen, retractados o de revistas secuestradas", () => {
    expect(rebuildAbstract(invert("a b c a"))).toBe("a b c a");
    const out = parseOpenAlex({
      results: [
        work("W1"),
        work("W2", { abstract_inverted_index: null }),
        work("W3", { is_retracted: true }),
        work("W4", { primary_location: { source: { display_name: "X", is_suspected_hijacked: true } } }),
        work("bad-id"),
      ],
    });
    expect(out.map((e) => e.id)).toEqual(["oa_W1"]);
    expect(out[0]).toMatchObject({ kind: "scientific", url: "https://doi.org/10.1000/W1", pub_types: ["Review"] });
    expect(out[0]!.source_name).toContain("Journal of Zoology (2019)");
    expect(out[0]!.fragment).toBe(ABSTRACT);
  });
});

const claim: Claim = {
  id: "c1", claim_text: "A un vecino de Badajoz le salieron alas y voló sobre la ciudad",
  normalized_claim: "A un vecino de Badajoz le salieron alas y voló sobre la ciudad",
  claim_type: "factual", temporal_scope: null, geographic_scope: "ES", checkworthy: 0.8, span: [0, 60],
};

describe("regla 13 (sentido común + respaldo académico)", () => {
  const cov = { factcheck_ok: true, statistics_applicable: false, statistics_ok: false, science_applicable: true, science_ok: true };
  const sci = (over: Partial<ScienceCheck> = {}): ScienceCheck => ({ category: "impossible", confidence: 0.95, principle: "Los humanos no tienen alas.", backing: 1, ...over });
  it("refuta solo si es imposible, con confianza alta y con respaldo", () => {
    expect(judgeByRules(claim, [], cov, sci())).toMatchObject({ label: "refuted", rule: 13 });
    expect(judgeByRules(claim, [], cov, sci({ backing: 0 })).label).not.toBe("refuted");
    expect(judgeByRules(claim, [], cov, sci({ confidence: 0.6 })).label).not.toBe("refuted");
    expect(judgeByRules(claim, [], cov, sci({ category: "very_unlikely" })).label).not.toBe("refuted");
  });
  it("nunca se aplica a opiniones", () => {
    expect(judgeByRules({ ...claim, claim_type: "opinion" }, [], cov, sci()).label).toBe("opinion");
  });
});

describe("pipeline: humano con alas", () => {
  const openAlexFetch = (results: unknown[]) => (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://api.openalex.org/")) return Response.json({ results });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  const llm = (quote: string | null): Llm => {
    const demo = new DemoLlm();
    return {
      name: "fake",
      extractClaims: demo.extractClaims.bind(demo),
      toEnglishQuery: async () => null,
      assessPlausibility: async () => plaus({ category: "contradicts_established", principle: "Los seres humanos no tienen alas ni pueden desarrollarlas.", query_en: "human wings flight anatomy", confidence: 0.95, alternative_explanations: ["montaje", "prótesis o disfraz"] }),
      checkHeadline: noHeadline,
      readEvidence: async (_c, ev) => ({ readings: ev.map((e) => ({ evidence_id: e.id, stance: quote ? "supports" as const : "neutral" as const, quote, same_claim: "same" as const, confidence: 0.9 })) }),
      judge: async (_c, _items, ctx) => ({
        label: ctx?.principle ? "refuted" as const : "insufficient" as const,
        rationale: "Contradice la anatomía humana.",
        cited_evidence_ids: ctx?.principle?.evidence_ids ?? [],
        confidence: 0.9,
        what_would_change: "Pruebas revisadas por pares.",
      }),
    };
  };
  const deps = (l: Llm, results: unknown[]): Deps => ({ llm: l, fetchImpl: openAlexFetch(results), mode: "live", maxClaims: 8 });

  it("con cita literal del resumen: falso, coinciden reglas e IA y se muestran las fuentes", async () => {
    const r = await assess({ claim, country: "ES" }, deps(llm("Humans lack wings and the forelimb anatomy required for powered flight."), [work("W1")]));
    expect(r.final.label).toBe("refuted");
    expect(r.engines.joint).toMatchObject({ case: 1, engines: "se_complementan" });
    expect(r.engines.documentary.label).not.toBe("refuted"); // el motor documental no encuentra pruebas
    expect(r.engines.joint.argument.join(" ")).toContain("montaje");
    expect(r.plausibility).toMatchObject({ category: "contradicts_established", searched: true });
    expect(r.plausibility!.backing).toHaveLength(1);
    expect(r.evidence.some((e) => e.id === "oa_W1")).toBe(true);
  });

  it("si la cita no es literal, no hay respaldo y no se desmiente", async () => {
    const r = await assess({ claim, country: "ES" }, deps(llm("Una cita inventada que no está en el resumen"), [work("W1")]));
    expect(r.final.label).not.toBe("refuted");
    expect(r.plausibility!.backing).toHaveLength(0);
    expect(r.engines.joint).toMatchObject({ case: 2, extraordinary: true, label: "unproven" });
  });

  it("si no hay artículos, se avisa pero no se desmiente", async () => {
    const r = await assess({ claim, country: "ES" }, deps(llm("x"), []));
    expect(r.final.label).not.toBe("refuted");
  });
});

describe("Europe PMC (reserva gratuita)", () => {
  const epmc = (id: string, over: Record<string, unknown> = {}) => ({
    id, source: "MED", doi: `10.1000/${id}`, title: "Evolution of <i>vertebrate</i> flight", pubYear: "2018",
    abstractText: `<h4>Background</h4>${ABSTRACT}`, journalInfo: { journal: { title: "Biology Letters" } },
    pubTypeList: { pubType: ["review-article", "Review", "Journal Article"] }, ...over,
  });

  it("limpia HTML y descarta retractados o sin resumen", async () => {
    const { parseEuropePmc } = await import("../src/connectors/europepmc");
    const out = parseEuropePmc({ resultList: { result: [
      epmc("111"),
      epmc("222", { pubTypeList: { pubType: ["Retracted Publication"] } }),
      epmc("333", { abstractText: "" }),
      epmc("bad id"),
    ] } });
    expect(out.map((e) => e.id)).toEqual(["epmc_MED_111"]);
    expect(out[0]).toMatchObject({ url: "https://doi.org/10.1000/111", title: "Evolution of vertebrate flight", pub_types: ["Review"] });
    expect(out[0]!.fragment).toBe(`Background ${ABSTRACT}`);
  });

  it("se usa si OpenAlex falla (p. ej. cupo diario agotado), y el resultado sigue siendo falso con cita", async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://api.openalex.org/")) return new Response("{}", { status: 429 });
      if (url.startsWith("https://www.ebi.ac.uk/europepmc/")) return Response.json({ resultList: { result: [epmc("111")] } });
      return new Response("{}", { status: 404 });
    }) as typeof fetch;
    const demo = new DemoLlm();
    const l: Llm = {
      name: "fake", extractClaims: demo.extractClaims.bind(demo), toEnglishQuery: async () => null,
      assessPlausibility: async () => plaus({ category: "contradicts_established", principle: "Los seres humanos no tienen alas.", query_en: "human wings flight", confidence: 0.95 }), checkHeadline: noHeadline,
      readEvidence: async (_c, ev) => ({ readings: ev.map((e) => ({ evidence_id: e.id, stance: "supports" as const, quote: "Humans lack wings and the forelimb anatomy required for powered flight.", same_claim: "same" as const, confidence: 0.9 })) }),
      judge: async (_c, _i, ctx) => ({ label: ctx?.principle ? "refuted" as const : "insufficient" as const, rationale: "x", cited_evidence_ids: ctx?.principle?.evidence_ids ?? [], confidence: 0.9, what_would_change: "x" }),
    };
    const r = await assess({ claim, country: "ES" }, { llm: l, fetchImpl, mode: "live", maxClaims: 8 });
    expect(r.plausibility).toMatchObject({ searched: true, databases: ["Europe PMC"] });
    expect(r.plausibility!.backing[0]!.source_name).toContain("Europe PMC");
    expect(r.final.label).toBe("refuted");
  });

  it("si fallan las dos bases, avisa y no desmiente", async () => {
    const fetchImpl = (async () => new Response("{}", { status: 503 })) as unknown as typeof fetch;
    const demo = new DemoLlm();
    const l: Llm = {
      name: "fake", extractClaims: demo.extractClaims.bind(demo), toEnglishQuery: async () => null,
      assessPlausibility: async () => plaus({ category: "contradicts_established", principle: "Los seres humanos no tienen alas.", query_en: "human wings flight", confidence: 0.95 }), checkHeadline: noHeadline,
      readEvidence: async () => ({ readings: [] }),
      judge: async () => ({ label: "insufficient" as const, rationale: "x", cited_evidence_ids: [], confidence: 0.5, what_would_change: "x" }),
    };
    const r = await assess({ claim, country: "ES" }, { llm: l, fetchImpl, mode: "live", maxClaims: 8 });
    expect(r.plausibility!.searched).toBe(false);
    expect(r.final.label).not.toBe("refuted");
    expect(r.limitations.join(" ")).toContain("OpenAlex y Europe PMC");
  });
});
