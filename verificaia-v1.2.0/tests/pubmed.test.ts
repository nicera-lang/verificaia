import { describe, expect, it } from "vitest";
import { parsePubMedXml, sensitiveDomain } from "../src/connectors/pubmed";
import { assess, extract, type Deps } from "../src/core/pipeline";
import { DemoLlm } from "../src/core/llm";
import type { Claim, Evidence, LlmReading } from "../src/core/schemas";
import { fakeFetch } from "./fixtures";

/** XML con la estructura de efetch de PubMed (contenido de prueba, no artículos reales). */
const XML = `<?xml version="1.0"?><PubmedArticleSet>
<PubmedArticle><MedlineCitation><PMID Version="1">111</PMID><Article>
<Journal><Title>Journal of Test Medicine</Title><JournalIssue><PubDate><Year>2014</Year></PubDate></JournalIssue></Journal>
<ArticleTitle>Vaccines are not associated with autism: a meta-analysis of case-control and cohort studies.</ArticleTitle>
<Abstract><AbstractText Label="RESULTS">There was no relationship between vaccination and autism (OR 0.99).</AbstractText>
<AbstractText Label="CONCLUSIONS">Vaccinations are not associated with the development of autism or autism spectrum disorder.</AbstractText></Abstract>
<PublicationTypeList><PublicationType UI="D016428">Journal Article</PublicationType><PublicationType UI="D017418">Meta-Analysis</PublicationType></PublicationTypeList>
</Article></MedlineCitation></PubmedArticle>
<PubmedArticle><MedlineCitation><PMID Version="1">222</PMID><Article>
<Journal><Title>Retracted Test Journal</Title><JournalIssue><PubDate><Year>1998</Year></PubDate></JournalIssue></Journal>
<ArticleTitle>An early report linking vaccines and developmental disorder.</ArticleTitle>
<Abstract><AbstractText>We describe twelve children with developmental regression after vaccination.</AbstractText></Abstract>
<PublicationTypeList><PublicationType>Journal Article</PublicationType><PublicationType>Retracted Publication</PublicationType></PublicationTypeList>
</Article></MedlineCitation></PubmedArticle>
<PubmedArticle><MedlineCitation><PMID>333</PMID><Article><Journal><Title>X</Title></Journal><ArticleTitle>Sin resumen</ArticleTitle></Article></MedlineCitation></PubmedArticle>
</PubmedArticleSet>`;

describe("PubMed", () => {
  const ev = parsePubMedXml(XML);
  it("extrae artículos con resumen, tipos y enlace", () => {
    expect(ev.map((e) => e.id)).toEqual(["pm_111", "pm_222"]);
    expect(ev[0]).toMatchObject({ kind: "scientific", url: "https://pubmed.ncbi.nlm.nih.gov/111/", published_at: "2014" });
    expect(ev[0]!.pub_types).toContain("Meta-Analysis");
    expect(ev[0]!.fragment).toContain("CONCLUSIONS: Vaccinations are not associated");
  });
  it("marca las retractaciones", () => {
    expect(ev[1]!.rating).toBe("Publicación retractada");
  });
});

describe("temas sensibles", () => {
  it("detecta salud, elecciones y derecho", () => {
    expect(sensitiveDomain("Las vacunas causan autismo")).toBe("salud");
    expect(sensitiveDomain("Hubo pucherazo con el voto por correo")).toBe("elecciones");
    expect(sensitiveDomain("Grabar a la policía es ilegal")).toBe("derecho");
    expect(sensitiveDomain("El paro bajó en 2024")).toBeNull();
  });
});

/** Modelo simulado que se comporta como uno real para PubMed. */
class ScienceLlm extends DemoLlm {
  override async toEnglishQuery(): Promise<string> {
    return "vaccines autism";
  }
  override async readEvidence(claim: Claim, evidence: Evidence[]): Promise<LlmReading> {
    return {
      readings: evidence.map((e) => ({
        evidence_id: e.id,
        same_claim: "same" as const,
        stance: e.id === "pm_111" ? ("contradicts" as const) : ("supports" as const),
        quote: e.id === "pm_111" ? "Vaccinations are not associated with the development of autism" : "developmental regression after vaccination",
        confidence: 0.9,
      })),
    };
  }
  override async judge() {
    return { label: "refuted" as const, rationale: "Un metaanálisis no encuentra relación.", cited_evidence_ids: ["pm_111"], confidence: 0.9, what_would_change: "Nuevas revisiones sistemáticas." };
  }
}

function fetchWithPubMed() {
  const base = fakeFetch();
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("esearch.fcgi")) return Response.json({ esearchresult: { idlist: ["111", "222"] } });
    if (url.includes("efetch.fcgi")) return new Response(XML, { headers: { "content-type": "text/xml" } });
    return base(input, init);
  }) as typeof fetch;
}

describe("bulo de salud con literatura científica", () => {
  it("refuta con un metaanálisis y marca como fuente dudosa el retractado (no como provisional)", async () => {
    const deps: Deps = { llm: new ScienceLlm(), fetchImpl: fetchWithPubMed(), mode: "live", maxClaims: 8 };
    const ex = await extract({ text: "Está demostrado que las vacunas causan autismo en los niños pequeños.", country: "ES", personal_data_ack: true }, deps);
    const r = await assess({ claim: ex.claims[0]!, country: "ES" }, deps);
    expect(r.final.label).toBe("refuted");
    expect(r.final.doubtful).toBe(true);
    expect(r.final.provisional).toBe(false);
    expect(r.final.doubtful_sources.length).toBe(1);
    expect(r.evidence.find((e) => e.id === "pm_222")?.reliability.level).toBe("dudosa");
    expect(r.evidence.find((e) => e.id === "pm_111")?.reliability.level).toBe("fiable");
    expect(r.sensitive_domain).toBe("salud");
    expect(r.limitations.join(" ")).toContain("retractado");
    expect(r.limitations.join(" ")).toContain("no da consejo médico");
    // El artículo retractado "apoya", pero no cuenta: no hay disputa.
    expect(r.rules.label).toBe("refuted");
  });

  it("en modo demostración no consulta PubMed y lo dice", async () => {
    const deps: Deps = { llm: new DemoLlm(), fetchImpl: fetchWithPubMed(), mode: "demo", maxClaims: 8 };
    const ex = await extract({ text: "Está demostrado que las vacunas causan autismo en los niños pequeños.", country: "ES", personal_data_ack: true }, deps);
    const r = await assess({ claim: ex.claims[0]!, country: "ES" }, deps);
    expect(r.evidence.some((e) => e.kind === "scientific")).toBe(false);
    expect(r.limitations.join(" ")).toContain("literatura científica requiere");
  });
});
