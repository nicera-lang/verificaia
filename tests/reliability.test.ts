import { describe, expect, it } from "vitest";
import { assessSource, usableAsProof } from "../src/core/reliability";
import { judgeByRules, type ReadEvidence } from "../src/core/rules";
import type { Claim, Evidence } from "../src/core/schemas";

const fc = (over: Partial<Evidence> = {}): Evidence => ({
  id: "f1",
  kind: "factcheck",
  source_name: "Newtral",
  url: "https://www.newtral.es/bulo/",
  title: "t",
  published_at: "2025-01-10",
  retrieved_at: "2026-12-11T00:00:00Z",
  fragment: "Conclusión: Falso",
  rating: "Falso",
  data: null,
  ...over,
});

describe("fiabilidad de fuentes", () => {
  it("un verificador reconocido es fiable", () => {
    expect(assessSource(fc()).level).toBe("fiable");
    expect(assessSource(fc({ url: "https://verifica.efe.com/x" })).level).toBe("fiable");
  });
  // 3.3: no estar en la lista es falta de información, no un motivo en contra.
  it("un verificador desconocido, sin fecha o sin conclusión queda «no evaluado»; sin https es dudoso", () => {
    expect(assessSource(fc({ url: "https://noticias-verdad.example.net/x", source_name: "Noticias Verdad" })).level).toBe("no_evaluada");
    expect(assessSource(fc({ published_at: null })).level).toBe("no_evaluada");
    expect(assessSource(fc({ rating: null })).level).toBe("no_evaluada");
    expect(assessSource(fc({ url: "http://www.newtral.es/x" })).level).toBe("dudosa");
    expect(assessSource(fc({ url: "http://www.newtral.es/x" })).reasons.join(" ")).toContain("https");
  });
  it("no se deja engañar por dominios parecidos", () => {
    expect(assessSource(fc({ url: "https://newtral.es.falso.example/x" })).level).not.toBe("fiable");
    expect(assessSource(fc({ url: "https://fakenewtral.es/x" })).level).not.toBe("fiable");
  });
  it("artículos científicos: retractados son dudosos; un caso aislado es fuente fiable pero no prueba", () => {
    const sci = (pub_types: string[]) => fc({ kind: "scientific", url: "https://pubmed.ncbi.nlm.nih.gov/1/", pub_types, rating: null, published_at: null });
    expect(assessSource(sci(["Meta-Analysis"])).level).toBe("fiable");
    expect(assessSource(sci(["Journal Article", "Retracted Publication"])).level).toBe("dudosa");
    expect(assessSource(sci(["Case Reports"])).level).toBe("fiable");
    expect(usableAsProof(sci(["Case Reports"]))).toBe(false);
    expect(usableAsProof(sci(["Meta-Analysis"]))).toBe(true);
    expect(assessSource(sci(["Journal Article"])).level).toBe("fiable");
  });
  it("una fuente dudosa no cuenta como prueba y se explica", () => {
    const claim: Claim = { id: "c1", claim_text: "Las antenas 5G propagan virus", normalized_claim: "Las antenas 5G propagan virus", claim_type: "factual", temporal_scope: null, geographic_scope: null, checkworthy: 0.9, span: [0, 30] };
    const r: ReadEvidence = { evidence: fc({ url: "https://blog-desconocido.example.net/x", source_name: "Blog X" }), stance: "contradicts", quote: "Conclusión: Falso", quote_valid: true, same_claim: "same", confidence: 0.95, stat: null };
    const out = judgeByRules(claim, [r], { factcheck_ok: true, statistics_applicable: false, statistics_ok: false });
    expect(out.label).not.toBe("refuted");
    expect(out.reasons.join(" ")).toContain("fuente no evaluada");
  });
});
