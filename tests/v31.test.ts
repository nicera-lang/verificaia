import { describe, expect, it } from "vitest";
import { bestBodyText, parseArticleHtml } from "../src/connectors/article";
import { sensitiveDomain } from "../src/connectors/pubmed";
import { bestSentenceSpan, locateSpan } from "../src/core/citations";
import { DemoLlm, type Llm } from "../src/core/llm";
import { extract, fixClaimType } from "../src/core/pipeline";
import { isKnownFactcheckerUrl } from "../src/core/reliability";
import { judgeByRules, type ReadEvidence } from "../src/core/rules";
import type { Claim, Evidence, LlmExtraction } from "../src/core/schemas";

const claim = (text: string, over: Partial<Claim> = {}): Claim => ({
  id: "c1", claim_text: text, normalized_claim: text, claim_type: "factual", temporal_scope: null, geographic_scope: "ES", checkworthy: 0.9, span: [0, text.length], ...over,
});
const ev = (over: Partial<Evidence>): Evidence => ({
  id: "e1", kind: "news", source_name: "Medio", url: "https://medio-a.es/x", title: "t", published_at: "2026-12-01",
  retrieved_at: "2026-12-23T00:00:00Z", fragment: "texto", rating: null, data: null, ...over,
});
const read = (e: Evidence, stance: ReadEvidence["stance"] = "supports"): ReadEvidence => ({
  evidence: e, stance, quote: "texto", quote_valid: true, same_claim: "same", confidence: 0.95, stat: null,
});
const cov = { factcheck_ok: true, statistics_applicable: false, statistics_ok: false, news_ok: true, reference_ok: true, science_applicable: true, science_ok: true };

describe("3.1 · lectura de enlaces", () => {
  const teaser = (t: string) => `<article class="destacado"><h3><a href="/otra">${t}</a></h3><p>${t} y algo más de texto para llegar.</p></article>`;
  const body = "<p>" + "Este es el cuerpo real de la verificación, con su explicación detallada de por qué el contenido es falso. ".repeat(6) + "</p>";
  const html = `<html><head><meta property="og:title" content="La ola de calor no la provocan los chemtrails"></head><body>
    ${teaser("El video que muestra a Trump con los ojos cerrados en la cumbre del G20 no corresponde al discurso de Javier Milei")}
    <main><h1>La ola de calor no la provocan los chemtrails</h1><div class="entry-content">${body}</div></main></body></html>`;
  it("no toma el titular destacado de otra noticia: elige el bloque con más texto propio", () => {
    const text = bestBodyText(html, "La ola de calor no la provocan los chemtrails");
    expect(text).toContain("cuerpo real de la verificación");
    expect(text).not.toContain("Trump con los ojos cerrados");
  });
  it("si el artículo sí está en <article>, lo sigue usando", () => {
    const h = `<html><body>${teaser("Otro titular que no es")}<article><h1>Título</h1>${body}</article></body></html>`;
    expect(parseArticleHtml(h, new URL("https://medio.es/n")).text).toContain("cuerpo real");
  });
  it("reconoce las páginas de verificadores, incluido el dominio nuevo de Polígrafo", () => {
    expect(isKnownFactcheckerUrl("https://verifica.efe.com/chemtrails-ola-calor-espana-falso/")).toBe(true);
    expect(isKnownFactcheckerUrl("https://poligrafo.iol.pt/fact-check/x")).toBe(true);
    expect(isKnownFactcheckerUrl("https://www.elpais.com/x")).toBe(false);
  });
});

describe("3.1 · extracción de afirmaciones", () => {
  it("una afirmación de salud con «es mentira» no es una opinión", () => {
    expect(fixClaimType("opinion", "El colesterol alto es una mentira: no supone ningún problema para la salud.")).toBe("causal");
    expect(fixClaimType("opinion", "Para mí, el mejor turrón es el de Jijona.")).toBe("opinion");
    expect(fixClaimType("opinion", "Creo que los móviles deberían estar prohibidos en los institutos.")).toBe("opinion");
  });
  it("detecta como salud temas que antes se escapaban", () => {
    for (const t of ["El colesterol alto es una mentira", "Mezclar fruta fermenta en el estómago", "Las vacunas de ARN mensajero alteran nuestro ADN", "Los zumos detox eliminan toxinas"]) {
      expect(sensitiveDomain(t), t).toBe("salud");
    }
    expect(sensitiveDomain("Los pulpos tienen tres corazones y la sangre azul")).toBeNull();
  });
  it("localiza la afirmación aunque la IA cambie comillas o el punto final", () => {
    const text = "Nos están ocultando que en el accidente de tren de Adamuz hay «casi 100 muertos».";
    expect(locateSpan('en el accidente de tren de Adamuz hay "casi 100 muertos"', text)).not.toBeNull();
    expect(bestSentenceSpan("Están ocultando que en el accidente de Adamuz hay casi cien muertos", text)?.text).toBe(text);
  });
  it("si la IA no copia literalmente un mensaje corto, se analiza entero (no «0 afirmaciones»)", async () => {
    const text = "La felicitación navideña de la Casa Real para 2026 incluye una foto otoñal de los reyes y sus hijas tomada en Asturias.";
    const llm = new DemoLlm() as unknown as Llm;
    llm.extractClaims = async (): Promise<LlmExtraction> => ({ claims: [{ claim_text: "La Casa Real felicitó la Navidad con una foto en Asturias", normalized_claim: "La felicitación navideña de la Casa Real de 2026 incluye una foto tomada en Asturias.", claim_type: "factual", temporal_scope: "2025-12", geographic_scope: "ES", checkworthy: 0.7 }] });
    const r = await extract({ text, country: "ES", personal_data_ack: true } as never, { llm, fetchImpl: fetch, mode: "demo", maxClaims: 8 });
    expect(r.claims).toHaveLength(1);
    expect(r.claims[0]!.claim_text).toBe(text);
    expect(r.limitations.join(" ")).not.toMatch(/No se encontraron afirmaciones/);
  });
});

describe("3.1 · salud: ni la prensa ni un estudio aislado confirman", () => {
  const twoNews = [read(ev({ id: "n1", url: "https://medio-a.es/x", source_name: "Medio A" })), read(ev({ id: "n2", url: "https://medio-b.com/y", source_name: "Medio B" }))];
  it("dos medios no confirman un tema de salud (regla 14 desactivada)", () => {
    const r = judgeByRules(claim("Mezclar fruta en el postre fermenta en el estómago."), twoNews, cov, { category: "not_applicable", confidence: 0, principle: "", backing: 0, sensitive: true, health: true });
    expect(r.label).not.toBe("supported");
  });
  it("fuera de salud, dos medios independientes siguen confirmando de forma provisional", () => {
    const r = judgeByRules(claim("El desalojo de la acampada de Sol fue el 3 de noviembre de 2026."), twoNews, cov, { category: "not_applicable", confidence: 0, principle: "", backing: 0, sensitive: false, health: false });
    expect(r).toMatchObject({ label: "supported", rule: 14 });
  });
  it("un estudio aislado no basta como conocimiento establecido (regla 15)", () => {
    const paper = read(ev({ id: "p1", kind: "scientific", url: "https://pubmed.ncbi.nlm.nih.gov/1/", source_name: "PubMed", pub_types: ["Journal Article"] }));
    const r = judgeByRules(claim("Las células humanas convierten ARN en ADN."), [paper], cov, { category: "not_applicable", confidence: 0, principle: "", backing: 0, sensitive: false });
    expect(r.label).not.toBe("supported");
    const review = read(ev({ id: "p2", kind: "scientific", url: "https://pubmed.ncbi.nlm.nih.gov/2/", source_name: "PubMed", pub_types: ["Systematic Review"] }));
    expect(judgeByRules(claim("Dato científico general."), [review], cov, { category: "not_applicable", confidence: 0, principle: "", backing: 0, sensitive: false }).label).toBe("supported");
  });
});

describe("3.2 · clasificación (errores del lote 1)", () => {
  it("hechos que la IA daba por opinión", () => {
    expect(fixClaimType("opinion", "Esta foto muestra a Mariano Rajoy y Manuel Fraga con narcotraficantes gallegos.")).toBe("factual");
    expect(fixClaimType("opinion", "Las obligaciones de transparencia del Reglamento europeo de Inteligencia Artificial son aplicables desde el 2 de agosto de 2026.")).toBe("factual");
    expect(fixClaimType("opinion", "Investigadores chinos han logrado revertir la diabetes tipo 1 y tipo 2 en humanos.")).not.toBe("opinion");
  });
  it("las opiniones de verdad siguen siendo opiniones", () => {
    for (const t of ["Creo que las series de antes eran mucho mejores que las de ahora: hoy todo es igual y no tiene alma.",
      "Hoy he ido al mercado y las naranjas estaban riquísimas; mañana vuelvo a por más.",
      "Los deberes en Primaria deberían prohibirse: los niños necesitan jugar más."]) expect(fixClaimType("opinion", t), t).toBe("opinion");
  });
  it("una predicción sin fuente no se desmiente con datos", () => {
    expect(fixClaimType("statistical", "El año que viene el precio de la vivienda en Madrid bajará un 20 %, ya lo veréis.")).toBe("prediction");
    expect(fixClaimType("statistical", "El Banco de España prevé que el PIB crezca un 2,6 % en 2026.")).toBe("statistical");
    expect(fixClaimType("factual", "WhatsApp permitirá usar un nombre de usuario en lugar del número de teléfono.")).toBe("factual");
  });
});
