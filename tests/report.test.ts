import { describe, expect, it } from "vitest";
// @ts-expect-error módulo JS del navegador sin tipos
import { buildReportModel, certaintyFor, contradictionsFor, reportBody, reportDocument, safeUrl } from "../public/report-core.js";

const ev = (over: Record<string, unknown> = {}) => ({
  id: "e1", kind: "factcheck", source_name: "Maldita.es", url: "https://maldita.es/x", title: "Es falso que…",
  published_at: "2026-03-01", rating: "Falso", fragment: "…", data: null, stance: "contradicts", quote: "Es falso que…",
  quote_valid: true, same_claim: "same", stat: null, reliability: { level: "fiable", reasons: [] }, ...over,
});
const assessment = (over: Record<string, unknown> = {}) => ({
  claim_id: "c1",
  final: { label: "refuted", provisional: false, agreement: "coinciden", confidence: "media", confidence_note: "", technical: "refuted", plain: "x", agreement_text: "", doubtful: false, doubtful_sources: [] },
  rules: { label: "refuted", rule: 3, reasons: ["Un verificador lo desmiente."] },
  llm: { label: "refuted", abstained: false, rationale: "El verificador lo desmiente con datos.", confidence: 0.9 },
  evidence: [ev()],
  verifier_links: [{ name: "Google Fact Check Explorer", url: "https://toolbox.google.com/factcheck/explorer/search/x;hl=es" }],
  limitations: ["Solo se consultaron fuentes en español."],
  what_would_change: "Una fuente oficial con datos distintos.",
  sensitive_domain: null, plausibility: null, versions: {},
  ...over,
});
const analysis = (as: unknown, text = "El agua del grifo provoca cáncer") => ({
  id: "11111111-1111-4111-8111-111111111111", created_at: "2026-12-19T09:00:00.000Z",
  input: { text, country: "ES", reference_date: null, article: null },
  extraction: { claims: [{ id: "c1", claim_text: text, claim_type: "factual" }], limitations: [], versions: { pipeline: "2.3.0", policy: "p", llm: "l", mode: "demo" } },
  assessments: [as],
});

describe("informe de verificación", () => {
  it("justifica el nivel de certeza con lo encontrado", () => {
    const c = certaintyFor({ claim_type: "factual" }, assessment());
    expect(c.level).toBe("Media");
    const all = c.reasons.join(" ");
    expect(all).toContain("misma conclusión");
    expect(all).toContain("0 la apoyan y 1 la contradice");
    expect(all).toContain("cita literal comprobada");
    expect(all).toContain("1 verificación publicada");
    expect(all).toContain("orientativa");
  });

  it("no da certeza a las opiniones", () => {
    const c = certaintyFor({ claim_type: "opinion" }, assessment({ final: { label: "opinion", agreement: "tipo_no_factual" } }));
    expect(c.level).toBe("No aplica");
  });

  it("detecta contradicciones entre fuentes fiables y entre comprobaciones", () => {
    const as = assessment({
      evidence: [ev(), ev({ id: "e2", source_name: "INE", kind: "statistic", stance: "supports" })],
      llm: { label: "supported", abstained: false, rationale: "", confidence: 0.6 },
    });
    const out = contradictionsFor(as).join(" ");
    expect(out).toContain("INE la apoya; Maldita.es la contradice");
    expect(out).toContain("reglas concluye «Las fuentes lo contradicen» y la de IA «Las fuentes lo confirman»");
    expect(contradictionsFor(assessment())).toEqual([]);
  });

  it("incluye evidencias, enlaces, limitaciones, fuentes y qué hacer", () => {
    const m = buildReportModel(analysis(assessment()));
    expect(m.tally.bad).toBe(1);
    const html = reportBody(m);
    for (const s of ["Informe de verificación", "Nivel de certeza: Media", "Evidencias", "Contradicciones", "Limitaciones",
      "Fuentes consultadas", "https://maldita.es/x", "No lo compartas", "Qué podría cambiar esta evaluación", "Google Fact Check Explorer"]) {
      expect(html).toContain(s);
    }
  });

  it("escapa el texto y bloquea enlaces peligrosos", () => {
    const evil = "<img src=x onerror=alert(1)>";
    const as = assessment({ evidence: [ev({ source_name: evil, url: "javascript:alert(1)" })] });
    const doc = reportDocument(buildReportModel(analysis(as, `${evil} afirma algo largo`)));
    expect(doc).not.toContain("<img");
    expect(doc).not.toContain("javascript:");
    expect(doc).toContain("&lt;img");
    expect(doc).not.toMatch(/<script/i);
    expect(safeUrl("javascript:alert(1)")).toBeNull();
  });

  it("marca las afirmaciones que no se pudieron comprobar", () => {
    const m = buildReportModel(analysis({ claim_id: "c1", error: "Servicio saturado" }));
    expect(reportBody(m)).toContain("No se pudo comprobar: Servicio saturado");
  });
});

describe("informe con los tres motores", () => {
  it("incluye motores, trazabilidad, aprendizaje y transparencia", async () => {
    const { assess } = await import("../src/core/pipeline");
    const { DemoLlm } = await import("../src/core/llm");
    const text = "A un vecino de Badajoz le salieron alas y voló sobre la ciudad.";
    const c = { id: "c1", claim_text: text, normalized_claim: text, claim_type: "factual" as const, temporal_scope: null, geographic_scope: "ES", checkworthy: 0.8, span: [0, text.length] as [number, number] };
    const as = await assess({ claim: c, country: "ES" }, { llm: new DemoLlm(), fetchImpl: (async () => new Response("{}", { status: 503 })) as unknown as typeof fetch, mode: "demo", maxClaims: 8 });
    const a = { ...analysis(as, text), extraction: { claims: [c], limitations: [], versions: { pipeline: "2.4.0", mode: "demo" }, headline_check: { headline: "¡URGENTE! Le salen alas", verdict: "sensationalist", title: "El titular usa recursos sensacionalistas", explanation: "" } } };
    const html = reportBody(buildReportModel(a));
    for (const s of ["Motor 1 · Sentido común", "Motor 2 · Verificación documental", "Motor 3 · Conclusión conjunta", "Tabla de trazabilidad",
      "Aprende a detectar este bulo", "Transparencia y limitaciones generales", "Uso de IA", "no se pudo consultar", "Titular:"]) {
      expect(html, s).toContain(s);
    }
  });
});
