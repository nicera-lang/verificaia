/**
 * Motores 1, 2 y 3: los siete casos de la síntesis, los tres ejemplos
 * obligatorios (delfines en el Guadiana, persona con alas, lluvia de peces),
 * lógica determinista, independencia de fuentes, titulares, temporalidad y
 * transparencia. La IA está simulada: estas pruebas comprueban la LÓGICA de
 * los motores, no la calidad de un modelo real (eso se mide con eval/).
 */
import { describe, expect, it } from "vitest";
import { DemoLlm, type Llm } from "../src/core/llm";
import { assess, extract, type Deps } from "../src/core/pipeline";
import { logicChecks } from "../src/core/logic";
import { originGroups, synthesize, type CommonSenseView } from "../src/core/engines";
import { newsKeywords, parseGdelt } from "../src/connectors/gdelt";
import { parseWikipedia } from "../src/connectors/wikipedia";
import { detectTechniques } from "../src/core/learn";
import type { Claim, LlmPlausibility } from "../src/core/schemas";
import type { ReadEvidence } from "../src/core/rules";
import { noHeadline, plaus } from "./helpers/plaus";

const claim = (text: string, over: Partial<Claim> = {}): Claim => ({
  id: "c1", claim_text: text, normalized_claim: text, claim_type: "factual", temporal_scope: null, geographic_scope: "ES", checkworthy: 0.8, span: [0, text.length], ...over,
});

const ABSTRACT = "Humans lack wings and the forelimb anatomy required for powered flight. Vertebrate wings evolved from forelimbs in birds and bats.";
const invert = (t: string) => { const i: Record<string, number[]> = {}; t.split(" ").forEach((w, k) => (i[w] ??= []).push(k)); return i; };

type Route = (url: string) => Response | null;
const fetchOf = (...routes: Route[]) => (async (input: RequestInfo | URL) => {
  const url = String(input instanceof Request ? input.url : input);
  for (const r of routes) { const res = r(url); if (res) return res; }
  return new Response("{}", { status: 404 });
}) as typeof fetch;
const gdelt = (articles: unknown[]): Route => (u) => (u.startsWith("https://api.gdeltproject.org/") ? Response.json({ articles }) : null);
const gdeltLimited: Route = (u) => (u.startsWith("https://api.gdeltproject.org/") ? new Response("Please limit requests to one every 5 seconds", { status: 200 }) : null);
const wiki = (title: string, extract: string): Route => (u) => (u.startsWith("https://es.wikipedia.org/")
  ? Response.json({ query: { pages: [{ pageid: 7, title, extract, fullurl: `https://es.wikipedia.org/wiki/${encodeURIComponent(title)}`, index: 1 }] } }) : null);
const openalex = (results: unknown[]): Route => (u) => (u.startsWith("https://api.openalex.org/") ? Response.json({ results }) : null);

/** IA simulada: Motor 1 fijo; el lector apoya los titulares que contienen `supportWord`. */
function fakeLlm(p: Partial<LlmPlausibility>, o: { supportWord?: string; denyWord?: string; principleQuote?: string } = {}): Llm {
  const demo = new DemoLlm();
  return {
    name: "fake",
    extractClaims: demo.extractClaims.bind(demo),
    toEnglishQuery: async () => null,
    assessPlausibility: async () => plaus(p),
    checkHeadline: noHeadline,
    readEvidence: async (c, ev) => ({
      readings: ev.map((e) => {
        if (e.kind === "scientific" && o.principleQuote) return { evidence_id: e.id, stance: "supports" as const, quote: o.principleQuote, same_claim: "same" as const, confidence: 0.9 };
        if (o.denyWord && e.title.includes(o.denyWord)) return { evidence_id: e.id, stance: "contradicts" as const, quote: e.title, same_claim: "same" as const, confidence: 0.9 };
        if (o.supportWord && e.title.includes(o.supportWord)) return { evidence_id: e.id, stance: "supports" as const, quote: e.title, same_claim: "same" as const, confidence: 0.9 };
        return { evidence_id: e.id, stance: "neutral" as const, quote: null, same_claim: "different" as const, confidence: 0.5 };
      }),
    }),
    judge: async (_c, items) => {
      const sup = items.filter((i) => o.supportWord && i.evidence.title.includes(o.supportWord)).map((i) => i.evidence.id);
      return sup.length
        ? { label: "supported" as const, rationale: "Lo cuentan varios medios.", cited_evidence_ids: sup, confidence: 0.7, what_would_change: "" }
        : { label: "insufficient" as const, rationale: "", cited_evidence_ids: [], confidence: 0.4, what_would_change: "" };
    },
  };
}
const live = (llm: Llm, fetchImpl: typeof fetch): Deps => ({ llm, fetchImpl, mode: "live", maxClaims: 8 });
const art = (domain: string, title: string) => ({ url: `https://${domain}/n/1`, title, seendate: "20261201T100000Z", domain, language: "Spanish", sourcecountry: "Spain" });

describe("Motor 1 · lógica y matemáticas (sin IA)", () => {
  it("detecta fechas imposibles, porcentajes imposibles y partes que superan el total", () => {
    expect(logicChecks("El 30 de febrero de 2025 se inauguró el puente.").map((i) => i.kind)).toEqual(["impossible_date"]);
    expect(logicChecks("El 29 de febrero de 2024 hubo un eclipse.")).toEqual([]);
    expect(logicChecks("El 120 % de los vecinos firmó la petición.").map((i) => i.kind)).toEqual(["percent_over_100"]);
    expect(logicChecks("Las ventas aumentaron un 150 % de los niveles previos.")).toEqual([]);
    expect(logicChecks("El 70 % votó a favor y el 45 % votó en contra.").map((i) => i.kind)).toEqual(["parts_exceed_total"]);
    expect(logicChecks("En 2031 se celebró la cumbre.", "2026-12-19").map((i) => i.kind)).toEqual(["future_event_as_past"]);
  });
  it("una fecha imposible no se declara falsa: es una anomalía pendiente (caso 2)", async () => {
    const r = await assess({ claim: claim("El 30 de febrero de 2025 se inauguró el puente de Badajoz."), country: "ES" }, live(fakeLlm({ category: "compatible" }), fetchOf(gdelt([]))));
    expect(r.engines.common_sense.category).toBe("logically_impossible");
    expect(r.engines.joint).toMatchObject({ case: 2, label: "unproven", extraordinary: true });
  });
});

describe("Ejemplos obligatorios", () => {
  it("A · delfines en el Guadiana: extraordinaria, NO falsa; si hay cobertura independiente, se revisa (caso 3 no; noticias = confirmación provisional)", async () => {
    const text = "Se han descubierto delfines en el río Guadiana a la altura de Ayamonte.";
    const m1 = { category: "extraordinary" as const, exceptions: ["Los delfines marinos entran a veces en estuarios."], context_topic_es: "delfín de río", alternative_explanations: ["confusión con otra especie"] };
    // Sin pruebas: caso 2.
    const none = await assess({ claim: claim(text), country: "ES" }, live(fakeLlm(m1), fetchOf(gdelt([]), wiki("Delfín de río", "Los delfines de río son mamíferos que viven en agua dulce o salobre en ríos de Asia y América del Sur."))));
    expect(none.engines.joint).toMatchObject({ case: 2, label: "unproven", extraordinary: true });
    expect(none.final.label).not.toBe("refuted");
    expect(none.engines.common_sense.context[0]!.title).toBe("Delfín de río");
    expect(none.engines.documentary.checks.find((c) => c.service.startsWith("Prensa"))!.status).toBe("sin_resultados");
    // Con dos medios independientes que lo cuentan (sin fuente primaria): discrepancia explicada (caso 5).
    const news = await assess({ claim: claim(text), country: "ES" }, live(fakeLlm(m1, { supportWord: "delfines" }), fetchOf(
      gdelt([art("diarioa.es", "Avistan delfines en el Guadiana junto a Ayamonte"), art("periodicob.es", "Un grupo de delfines remonta el Guadiana hasta el puente internacional")]),
      wiki("Delfín", "Los delfines son cetáceos odontocetos muy diversos que habitan sobre todo en los mares y océanos."),
    )));
    expect(news.engines.documentary.label).toBe("supported");
    expect(news.rules.rule).toBe(14);
    expect(news.engines.documentary.independent_origins).toBe(2);
    expect(news.engines.joint.case).toBe(5);
    expect(news.final.label).not.toBe("refuted");
  });

  it("B · persona con alas: contradice conocimientos consolidados; contempla montajes y prótesis antes de concluir", async () => {
    const r = await assess({ claim: claim("Una persona ha desarrollado alas naturales y puede volar.") , country: "ES" }, live(
      fakeLlm({ category: "contradicts_established", principle: "La anatomía humana no permite el vuelo activo con alas biológicas.", query_en: "human wings flight", confidence: 0.95, alternative_explanations: ["montaje", "prótesis", "disfraz"] },
        { principleQuote: "Humans lack wings and the forelimb anatomy required for powered flight." }),
      fetchOf(gdelt([]), openalex([{ id: "https://openalex.org/W1", doi: "https://doi.org/10.1/x", title: "Flight", publication_year: 2020, type: "review", is_retracted: false, abstract_inverted_index: invert(ABSTRACT), primary_location: { source: { display_name: "J Zool", is_suspected_hijacked: false } } }])),
    ));
    expect(r.engines.common_sense.backing).toHaveLength(1);
    expect(r.final.label).toBe("refuted");
    expect(r.engines.joint.argument.join(" ")).toMatch(/montaje.*prótesis.*disfraz/);
    expect(r.engines.joint.case).toBe(1);
    expect(r.learn!.steps.join(" ")).toContain("Descarta otras explicaciones");
  });

  it("C · lluvia de peces: no se descarta por absurda; contexto de antecedentes y pendiente de pruebas", async () => {
    const r = await assess({ claim: claim("Ha llovido pescado en una localidad de Badajoz.") , country: "ES" }, live(
      fakeLlm({ category: "extraordinary", explanation: "Fenómeno raro pero documentado.", exceptions: ["Trombas marinas"], context_topic_es: "lluvia de animales", alternative_explanations: ["inundación", "broma"] }),
      fetchOf(gdelt([]), wiki("Lluvia de animales", "La lluvia de animales es un fenómeno meteorológico poco frecuente en el que caen animales del cielo, como peces o ranas.")),
    ));
    expect(r.engines.common_sense.category).toBe("extraordinary");
    expect(r.engines.joint).toMatchObject({ case: 2, label: "unproven" });
    expect(r.engines.joint.argument.join(" ")).toContain("no es falsa porque parezca absurda");
    expect(r.evidence.some((e) => e.kind === "reference" && e.evidence_type === "contexto")).toBe(true);
  });
});

describe("Motor 3 · síntesis (siete casos)", () => {
  const m1 = (over: Partial<CommonSenseView> = {}): CommonSenseView => ({
    category: "compatible", title: "", explanation: "", principle: "", domains: [], contradictions: [], exceptions: [], alternative_explanations: [],
    limitations: [], logic_issues: [], satire_suspected: false, confidence: 0.8, backing: [], context: [], databases: [], searched: false, evaluated_by: "ia_y_reglas", ...over,
  });
  const strong = (stance: "supports" | "contradicts", name = "INE"): ReadEvidence => ({
    evidence: { id: `e_${name}_${stance}`, kind: "statistic", source_name: name, url: `https://${name.toLowerCase()}.es/x`, title: `${name} dato`, published_at: "2026", retrieved_at: "", fragment: "x", rating: null, data: null },
    stance, quote: "x", quote_valid: true, same_claim: "not_applicable", confidence: 1, stat: { verdict: stance === "supports" ? "matches" : "does_not_match", kind: "level", claimed: null, official: 1, base_official: null, difference: 0, tolerance: 0, explanation: "coincide" },
  });
  const c = claim("Algo ocurrió en 2025.", { temporal_scope: "2025" });
  const run = (mm: CommonSenseView, label: Parameters<typeof synthesize>[0]["doc"]["label"], readings: ReadEvidence[] = []) =>
    synthesize({ claim: c, m1: mm, doc: { label, provisional: false, confidence: "alta" }, readings, checks: [] });

  it("1 · ambos coinciden en que es falsa", () => expect(run(m1({ category: "contradicts_established" }), "refuted", [strong("contradicts")])).toMatchObject({ case: 1, engines: "coinciden", label: "refuted" }));
  it("2 · anomalía sin pruebas: extraordinaria, no falsa", () => expect(run(m1({ category: "extraordinary" }), "insufficient")).toMatchObject({ case: 2, label: "unproven", extraordinary: true }));
  it("3 · improbable pero con pruebas sólidas: se revisa el razonamiento", () => {
    const j = run(m1({ category: "extraordinary", exceptions: ["trombas marinas"] }), "supported", [strong("supports")]);
    expect(j).toMatchObject({ case: 3, label: "supported", engines: "discrepan" });
    expect(j.argument.join(" ")).toContain("Se revisa el razonamiento inicial");
  });
  it("4 · plausible pero no documentada: no se confunde posibilidad con confirmación", () => expect(run(m1({ category: "plausible_unproven" }), "unproven")).toMatchObject({ case: 4, label: "unproven", title: "Posible, pero no confirmada" }));
  it("5 · discrepancia explícita cuando solo hay titulares frente a una anomalía", () => expect(run(m1({ category: "contradicts_established" }), "supported")).toMatchObject({ case: 5, engines: "discrepan", label: "unproven" }));
  it("6 · fuentes contradictorias", () => expect(run(m1(), "disputed", [strong("supports", "INE"), strong("contradicts", "Eurostat")])).toMatchObject({ case: 6, label: "disputed" }));
  it("7 · explicación alternativa (sátira)", () => expect(run(m1({ satire_suspected: true }), "insufficient")).toMatchObject({ case: 7, label: "unproven" }));
  it("se abstiene cuando ninguna información permite decidir", () => expect(run(m1({ category: "not_evaluable" }), "insufficient")).toMatchObject({ abstained: true, label: "insufficient" }));
  it("sin respaldo académico, ni lo «imposible» se declara falso", () => expect(run(m1({ category: "contradicts_established", backing: [] }), "insufficient").label).toBe("unproven"));
  it("opiniones y predicciones no se comparan", () => {
    const j = synthesize({ claim: claim("Es vergonzoso.", { claim_type: "opinion" }), m1: m1({ category: "not_evaluable" }), doc: { label: "opinion", provisional: false, confidence: "media" }, readings: [], checks: [] });
    expect(j).toMatchObject({ case: 0, label: "opinion", engines: "no_aplica" });
  });
});

describe("Motor 2 · independencia, transparencia y temporalidad", () => {
  it("la misma nota copiada por varios medios cuenta como un único origen", () => {
    const g = originGroups([
      { url: "https://a.es/1", title: "Llueven peces en un pueblo de Badajoz tras una tormenta", source_name: "a.es" },
      { url: "https://b.es/2", title: "Llueven peces en un pueblo de Badajoz tras una fuerte tormenta", source_name: "b.es" },
      { url: "https://c.es/3", title: "Vecinos recogen pescado caído del cielo", source_name: "c.es" },
      { url: "https://a.es/4", title: "Otro artículo de a.es", source_name: "a.es" },
    ]);
    expect(g).toHaveLength(2);
  });
  it("distingue búsqueda sin resultados de búsqueda que no pudo ejecutarse (límite)", async () => {
    const r = await assess({ claim: claim("Ha llovido pescado en una localidad de Badajoz."), country: "ES" }, live(fakeLlm({ category: "extraordinary" }), fetchOf(gdeltLimited)));
    const ch = r.engines.documentary.checks.find((c) => c.service.startsWith("Prensa"))!;
    expect(ch.status).toBe("limite");
    expect(r.engines.joint.unknowns.join(" ")).toContain("límite");
  });
  it("una afirmación con fecha no se desmiente con datos actuales", async () => {
    const r = await assess({ claim: claim("Ha llovido pescado en 2019 en una localidad.", { temporal_scope: "2019" }), country: "ES", context: { published_at: "2019-05-01" } }, live(fakeLlm({ category: "extraordinary" }), fetchOf(gdelt([]))));
    expect(r.engines.documentary.temporal).toMatchObject({ event_period: "2019", published_at: "2019-05-01" });
  });
});

describe("Fuentes nuevas: GDELT y Wikipedia", () => {
  it("GDELT: un artículo por medio, solo titular, fecha normalizada", () => {
    const ev = parseGdelt({ articles: [art("a.es", "Titular de prueba suficientemente largo"), art("a.es", "Otro titular del mismo medio aquí"), { url: "javascript:x", title: "malo malo malo malo", domain: "x.es" }] });
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: "news", published_at: "2026-12-01", fragment: "Titular de prueba suficientemente largo" });
  });
  it("palabras clave: nombres propios primero, sin palabras vacías", () => {
    expect(newsKeywords("Se han descubierto delfines en el río Guadiana a la altura de Ayamonte.")).toEqual(["Guadiana", "Ayamonte", "descubierto", "delfines"]);
  });
  it("Wikipedia: solo es.wikipedia.org y con extracto suficiente", () => {
    const ev = parseWikipedia({ query: { pages: [
      { pageid: 1, title: "A", extract: "x".repeat(100), fullurl: "https://es.wikipedia.org/wiki/A", index: 2 },
      { pageid: 2, title: "B", extract: "corto", fullurl: "https://es.wikipedia.org/wiki/B", index: 1 },
      { pageid: 3, title: "C", extract: "y".repeat(100), fullurl: "https://evil.example/wiki/C", index: 3 },
    ] } });
    expect(ev.map((e) => e.title)).toEqual(["A"]);
  });
});

describe("Titulares y aprendizaje", () => {
  it("detecta un titular sensacionalista aunque la IA no lo marque", async () => {
    const ex = await extract({ text: "Un estudio del ayuntamiento recomienda reducir la bollería en los recreos de dos colegios de la ciudad durante el próximo curso.", country: "ES", personal_data_ack: true, headline: "¡URGENTE! PROHÍBEN EL PAN en los colegios" },
      { llm: Object.assign(new DemoLlm(), { checkHeadline: noHeadline }), fetchImpl: fetch, mode: "demo", maxClaims: 8 });
    expect(ex.headline_check).toMatchObject({ verdict: "sensationalist" });
    expect(ex.headline_check!.techniques.map((t) => t.name)).toContain("Urgencia y llamada a compartir");
  });
  it("las técnicas se detectan sin juzgar a nadie", () => {
    expect(detectTechniques("Un médico confirma que esta infusión cura el cáncer en 3 días. ¡Compártelo!").map((t) => t.name))
      .toEqual(expect.arrayContaining(["Urgencia y llamada a compartir", "Autoridad anónima o falso experto", "Remedio o solución milagrosa"]));
  });
});

describe("Técnicas con acentos y mayúsculas", () => {
  it("reconoce «última hora», «compártelo» y mayúsculas acentuadas", () => {
    const names = detectTechniques("ÚLTIMA HORA: PROHÍBEN EL PAN. Compártelo ya").map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["Urgencia y llamada a compartir", "Mayúsculas para llamar la atención"]));
    expect(detectTechniques("El 100 % de los casos")[0]!.name).toBe("Generalización absoluta");
    expect(detectTechniques("Un texto normal y tranquilo sobre el tiempo de mañana.")).toEqual([]);
  });
});

describe("Correcciones tras la evaluación real (19/12/2026)", () => {
  it("B17 · «superó el 50 %» es un umbral, no una cifra exacta", async () => {
    const { interpretClaim, evaluateStatClaim } = await import("../src/core/statistics");
    const m = interpretClaim("En 2013 la tasa de paro juvenil en España superó el 50 %.");
    expect(m.kind).toBe("threshold");
    const series = { unit: "percent", measure: "rate" } as Parameters<typeof evaluateStatClaim>[1];
    expect(evaluateStatClaim(m, series, { value: 55.5, label: "2013" }, null).verdict).toBe("matches");
    expect(evaluateStatClaim(m, series, { value: 45, label: "2013" }, null).verdict).toBe("does_not_match");
    const lt = interpretClaim("El paro juvenil fue de menos del 20 % en 2024.");
    expect(lt).toMatchObject({ kind: "threshold", op: "lt" });
    expect(interpretClaim("La tasa de paro fue del 12 % en 2024.").kind).toBe("level");
  });

  it("B05/B07/B18 · un hecho extraordinario clasificado como «no comprobable» se investiga igualmente", async () => {
    const text = "Ha llovido pescado en una localidad.";
    const r = await assess({ claim: claim(text, { claim_type: "unverifiable", checkworthy: 0.2 }), country: "ES" },
      live(fakeLlm({ category: "extraordinary", context_topic_es: "lluvia de animales" }), fetchOf(gdelt([]), wiki("Lluvia de animales", "La lluvia de animales es un fenómeno meteorológico poco frecuente en el que caen animales del cielo."))));
    expect(r.engines.common_sense.category).toBe("extraordinary");
    expect(r.engines.joint).toMatchObject({ case: 2, label: "unproven" });
    expect(r.limitations.join(" ")).toContain("se ha investigado como tal");
  });

  it("una afirmación de verdad vaga sigue sin evaluarse", async () => {
    const r = await assess({ claim: claim("Las cosas están cambiando mucho.", { claim_type: "unverifiable" }), country: "ES" }, live(fakeLlm({ category: "not_evaluable" }), fetchOf(gdelt([]))));
    expect(r.final.label).toBe("unverifiable");
  });

  it("B22 · el sentido común no juzga cifras concretas (eso es del motor documental)", async () => {
    const r = await assess({ claim: claim("El precio de la vivienda subió un 12,7 % en España en 2025.", { claim_type: "statistical" }), country: "ES" },
      live(fakeLlm({ category: "logically_impossible", contradictions: [] }), fetchOf(gdelt([]))));
    expect(r.engines.common_sense.category).toBe("not_evaluable");
  });

  it("«lógicamente imposible» sin contradicción concreta se rebaja a «extraordinaria»", async () => {
    const r = await assess({ claim: claim("Un vecino vio un ovni sobre Mérida.") , country: "ES" }, live(fakeLlm({ category: "logically_impossible", contradictions: [] }), fetchOf(gdelt([]))));
    expect(r.engines.common_sense.category).toBe("extraordinary");
  });
});

describe("2.12 · prensa consultada desde el navegador", () => {
  const text = "Se han descubierto delfines en el río Guadiana a la altura de Ayamonte.";
  const m1 = { category: "extraordinary" as const, exceptions: [], context_topic_es: "delfín de río", alternative_explanations: [] };
  const hint = [art("diarioa.es", "Avistan delfines en el Guadiana junto a Ayamonte"), art("periodicob.es", "Un grupo de delfines remonta el Guadiana hasta el puente internacional")]
    .map(({ url, title, domain, seendate, sourcecountry }) => ({ url, title, domain, seendate, sourcecountry }));

  it("usa los titulares del navegador y no vuelve a consultar GDELT desde el servidor", async () => {
    let serverCalls = 0;
    const r = await assess({ claim: claim(text), country: "ES", news_hint: hint }, live(fakeLlm(m1, { supportWord: "delfines" }), fetchOf(
      (u) => (u.startsWith("https://api.gdeltproject.org/") ? (serverCalls++, gdeltLimited(u)) : null),
      wiki("Delfín", "Los delfines son cetáceos odontocetos muy diversos que habitan sobre todo en los mares y océanos."),
    )));
    expect(serverCalls).toBe(0);
    const check = r.engines.documentary.checks.find((c) => c.service.startsWith("Prensa"))!;
    expect(check.status).toBe("con_resultados");
    expect(check.detail).toContain("desde tu navegador");
    expect(r.rules.rule).toBe(14);
  });

  it("una lista vacía del navegador cuenta como «sin resultados» (no como fallo)", async () => {
    const r = await assess({ claim: claim(text), country: "ES", news_hint: [] }, live(fakeLlm(m1), fetchOf(gdeltLimited)));
    expect(r.engines.documentary.checks.find((c) => c.service.startsWith("Prensa"))!.status).toBe("sin_resultados");
  });

  it("sin pista del navegador, un 429 de GDELT se registra como límite", async () => {
    const r = await assess({ claim: claim(text), country: "ES" }, live(fakeLlm(m1), fetchOf((u) => (u.startsWith("https://api.gdeltproject.org/") ? new Response("Please limit requests to one every 5 seconds", { status: 429 }) : null))));
    const check = r.engines.documentary.checks.find((c) => c.service.startsWith("Prensa"))!;
    expect(check.status).not.toBe("con_resultados");
    expect(r.limitations.join(" ")).toContain("GDELT");
  });

  it("el navegador y el servidor eligen las mismas palabras clave", async () => {
    // @ts-expect-error módulo JavaScript del navegador sin tipos
    const client = await import("../public/news-client.js");
    for (const t of [text, "El Gobierno aprobó ayer en Madrid la nueva ley de vivienda con 176 votos.", "Messi dijo que dejará el fútbol en 2027"]) {
      expect(client.newsKeywords(t)).toEqual(newsKeywords(t));
    }
    expect(client.toHints({ articles: [{ url: "http://inseguro.es/x", title: "No" }, { url: "https://ok.es/x", title: "Sí", domain: "ok.es" }] })).toHaveLength(1);
  });
});

describe("2.12 · consulta de prensa en el navegador (news-client.js)", () => {
  it("devuelve titulares si GDELT responde y null si limita o no aplica", async () => {
    // @ts-expect-error módulo JavaScript del navegador sin tipos
    const { newsHintsFor } = await import("../public/news-client.js");
    const c = claim("Se han descubierto delfines en el río Guadiana a la altura de Ayamonte.");
    const ok = (async () => Response.json({ articles: [art("diarioa.es", "Avistan delfines en el Guadiana")] })) as typeof fetch;
    expect(await newsHintsFor(c, { fetchImpl: ok })).toHaveLength(1);
    expect(await newsHintsFor({ ...c, claim_type: "opinion" }, { fetchImpl: ok })).toBeNull();
  }, 20_000);
});
