import { afterEach, describe, expect, it } from "vitest";
import { handleApi, setFetchForTests, type Env } from "../src/worker/index";
import { LlmExtraction, LlmReading, LlmVerdict } from "../src/core/schemas";

const live: Env = {
  ASSETS: { fetch: async () => new Response("ok") } as unknown as Fetcher,
  MODE: "live",
  MISTRAL_API_KEY: "test-key",
  DAILY_LIMIT_PER_IP: "100",
};
const TEXT = "La tasa de paro juvenil en España fue del 28,7 % en 2023. Las vacunas contienen chips 5G.";
const extractReq = () =>
  new Request("https://x.test/api/v1/claims/extract", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: TEXT, personal_data_ack: true }),
  });
const mistral = (status: number, content?: unknown) => async (input: RequestInfo | URL) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://api.mistral.ai/")) {
    return new Response(JSON.stringify({ choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] }), { status });
  }
  return new Response("{}", { status: 404 });
};

describe("la IA falla sin tumbar el análisis", () => {
  afterEach(() => setFetchForTests(null));

  it("clave de Mistral no válida (401): separa por frases y lo avisa", async () => {
    setFetchForTests(mistral(401) as typeof fetch);
    const r = await handleApi(extractReq(), live);
    expect(r.status).toBe(200);
    const body = (await r.json()) as { claims: unknown[]; limitations: string[] };
    expect(body.claims.length).toBeGreaterThan(0);
    expect(body.limitations.join(" ")).toContain("separador automático");
  });

  it("salida de la IA ilegible: también se recupera", async () => {
    setFetchForTests(mistral(200, "esto no es JSON") as typeof fetch);
    const r = await handleApi(extractReq(), live);
    expect(r.status).toBe(200);
  });

  it("cuota agotada (429 tras reintentos): sigue el análisis sin IA y lo avisa", async () => {
    setFetchForTests(mistral(429) as typeof fetch);
    const r = await handleApi(extractReq(), live);
    expect(r.status).toBe(200);
    const body = (await r.json()) as { limitations: string[] };
    expect(body.limitations.join(" ")).toMatch(/código: quota_429/);
  });

  it("salida de Mistral con pequeñas desviaciones se acepta", async () => {
    setFetchForTests(mistral(200, {
      claims: [{ claim_text: "La tasa de paro juvenil en España fue del 28,7 % en 2023", claim_type: "Estadística", checkworthy: "0,9" }],
    }) as typeof fetch);
    const r = await handleApi(extractReq(), live);
    expect(r.status).toBe(200);
    const body = (await r.json()) as { claims: { claim_type: string; checkworthy: number; normalized_claim: string }[] };
    expect(body.claims[0]!).toMatchObject({ claim_type: "statistical", checkworthy: 0.9 });
    expect(body.claims[0]!.normalized_claim).toContain("paro juvenil");
  });
});

describe("esquemas tolerantes", () => {
  it("lecturas y veredictos con formatos imperfectos", () => {
    const read = LlmReading.parse({ readings: [{ evidence_id: 7, stance: "Desmiente", confidence: 80 }] });
    expect(read.readings[0]!).toMatchObject({ evidence_id: "7", stance: "contradicts", confidence: 0.8, quote: null });
    const v = LlmVerdict.parse({ label: "inventada", rationale: "x".repeat(3000), cited_evidence_ids: "f1" });
    expect(v.label).toBe("insufficient");
    expect(v.rationale.length).toBe(1200);
    expect(v.cited_evidence_ids).toEqual([]);
    expect(LlmExtraction.parse({ claims: [{ claim_text: "Hola mundo bonito", claim_type: "rara" }] }).claims[0]!.claim_type).toBe("factual");
  });
});

describe("diagnóstico de servicios", () => {
  afterEach(() => setFetchForTests(null));
  it("informa del estado de las claves sin exponerlas", async () => {
    setFetchForTests((async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      return new Response("{}", { status: url.includes("mistral") ? 401 : 200 });
    }) as typeof fetch);
    const r = await handleApi(new Request("https://x.test/api/v1/health?check=services", { headers: { "x-diag-token": "t0k3n-largo" } }), { ...live, FACTCHECK_API_KEY: "g-key", DIAG_TOKEN: "t0k3n-largo" });
    const body = (await r.json()) as { services: Record<string, { ok: boolean; status: number }> };
    expect(body.services.mistral).toMatchObject({ ok: false, status: 401 });
    expect(body.services.factcheck).toMatchObject({ ok: true, status: 200 });
    expect(JSON.stringify(body)).not.toContain("test-key");
    expect(JSON.stringify(body)).not.toContain("g-key");
  });
});

describe("formatos de respuesta de Mistral", () => {
  afterEach(() => setFetchForTests(null));
  const withRaw = (content: unknown) => (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://api.mistral.ai/")) return Response.json({ choices: [{ message: { content } }] });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  const claimJson = { claims: [{ claim_text: "La tasa de paro juvenil en España fue del 28,7 % en 2023", claim_type: "statistical", checkworthy: 0.9 }] };

  for (const [name, content] of [
    ["lista de fragmentos (razonamiento + texto)", [{ type: "thinking", thinking: [{ type: "text", text: "pienso…" }] }, { type: "text", text: JSON.stringify(claimJson) }]],
    ["bloque de código", "```json\n" + JSON.stringify(claimJson) + "\n```"],
    ["texto antes del JSON", "Aquí tienes: " + JSON.stringify(claimJson)],
    ["lista sin envoltorio", JSON.stringify(claimJson.claims)],
    ["campo en español", JSON.stringify({ afirmaciones: claimJson.claims })],
  ] as const) {
    it(`entiende: ${name}`, async () => {
      setFetchForTests(withRaw(content));
      const r = await handleApi(extractReq(), live);
      const body = (await r.json()) as { claims: { claim_type: string }[]; limitations: string[] };
      expect(r.status).toBe(200);
      expect(body.limitations.join(" ")).not.toContain("separador automático");
      expect(body.claims[0]!.claim_type).toBe("statistical");
    });
  }

  it("si de verdad falla, el aviso incluye un código", async () => {
    setFetchForTests(withRaw("nada útil"));
    const r = await handleApi(extractReq(), live);
    const body = (await r.json()) as { limitations: string[] };
    expect(body.limitations.join(" ")).toMatch(/código: bad_output/);
  });

  it("autodiagnóstico de la IA sin datos de nadie", async () => {
    setFetchForTests(withRaw(JSON.stringify(claimJson)));
    const r = await handleApi(new Request("https://x.test/api/v1/health?check=llm", { headers: { "x-diag-token": "t0k3n-largo" } }), { ...live, DIAG_TOKEN: "t0k3n-largo" });
    const body = (await r.json()) as { llm_check: { extract: { ok: boolean; claims: number } } };
    expect(body.llm_check.extract).toMatchObject({ ok: true, claims: 1 });
  });
});

describe("protecciones de la revisión final", () => {
  afterEach(() => setFetchForTests(null));
  it("el diagnóstico no gasta cuota sin token (ni con token equivocado)", async () => {
    let calls = 0;
    setFetchForTests((async () => { calls++; return new Response("{}"); }) as typeof fetch);
    for (const headers of [{}, { "x-diag-token": "otro" }] as Record<string, string>[]) {
      const r = await handleApi(new Request("https://x.test/api/v1/health?check=llm", { headers }), { ...live, DIAG_TOKEN: "t0k3n-largo" });
      expect(await r.json()).toMatchObject({ diagnostics: "requiere token" });
    }
    const noToken = await handleApi(new Request("https://x.test/api/v1/health?check=services"), live);
    expect(await noToken.json()).toMatchObject({ diagnostics: "requiere token" });
    expect(calls).toBe(0);
  });
  it("las comprobaciones (/claims/assess) también tienen límite por IP", async () => {
    const limited: Env = { ...live, MODE: "demo", ASSESS_LIMITER: { limit: async () => ({ success: false }) } };
    const claim = { id: "c1", claim_text: "El paro juvenil fue del 28,7 % en 2023", normalized_claim: "El paro juvenil fue del 28,7 % en 2023", claim_type: "statistical", temporal_scope: "2023", geographic_scope: "ES", checkworthy: 0.9, span: [0, 38] };
    const r = await handleApi(new Request("https://x.test/api/v1/claims/assess", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ claim, country: "ES" }) }), limited);
    expect(r.status).toBe(429);
  });
  it("rechaza cuerpos enormes aunque no declaren su tamaño", async () => {
    const big = new ReadableStream({ start(c) { for (let i = 0; i < 80; i++) c.enqueue(new TextEncoder().encode("x".repeat(1024))); c.close(); } });
    const r = await handleApi(new Request("https://x.test/api/v1/claims/extract", { method: "POST", headers: { "content-type": "application/json" }, body: big, duplex: "half" } as RequestInit), live);
    expect(r.status).toBe(413);
  });
});

describe("Workers AI (proveedor gratuito de Cloudflare)", () => {
  afterEach(() => setFetchForTests(null));
  const claimJson = { claims: [{ claim_text: "La tasa de paro juvenil en España fue del 28,7 % en 2023", claim_type: "statistical", checkworthy: 0.9 }] };
  const ai = (impl: (model: string, inputs: Record<string, unknown>) => Promise<unknown>) => ({ run: impl });

  it("extrae con Workers AI sin claves y en modo real", async () => {
    const seen: string[] = [];
    const env: Env = { ...live, MISTRAL_API_KEY: undefined, AI: ai(async (model, inputs) => { seen.push(model); expect(inputs.max_tokens).toBe(2048); return { response: JSON.stringify(claimJson) }; }) };
    const r = await handleApi(extractReq(), env);
    const body = (await r.json()) as { claims: unknown[]; limitations: string[]; versions: { llm: string; mode: string } };
    expect(body.claims.length).toBe(1);
    expect(body.versions).toMatchObject({ llm: "workers-ai", mode: "live" });
    expect(seen[0]).toBe("@cf/meta/llama-3.1-8b-instruct-fp8-fast");
    const health = await (await handleApi(new Request("https://x.test/api/v1/health"), env)).json();
    expect(health).toMatchObject({ mode: "live" });
  });

  it("acepta la respuesta ya como objeto (modo JSON)", async () => {
    const env: Env = { ...live, MISTRAL_API_KEY: undefined, AI: ai(async () => ({ response: claimJson })) };
    const body = (await (await handleApi(extractReq(), env)).json()) as { claims: unknown[] };
    expect(body.claims.length).toBe(1);
  });

  it("si se agota la cuota diaria, usa Mistral si hay clave; si no, sigue sin IA", async () => {
    const exhausted = ai(async () => { throw new Error("3036: Account limited: you have used up your daily free allocation of 10,000 neurons"); });
    setFetchForTests(mistral(200, claimJson) as typeof fetch);
    const withBackup = (await (await handleApi(extractReq(), { ...live, AI: exhausted })).json()) as { limitations: string[]; versions: { llm: string } };
    expect(withBackup.versions.llm).toBe("workers-ai+mistral");
    expect(withBackup.limitations.join(" ")).not.toContain("separador automático");
    const alone = (await (await handleApi(extractReq(), { ...live, MISTRAL_API_KEY: undefined, AI: exhausted })).json()) as { limitations: string[] };
    expect(alone.limitations.join(" ")).toMatch(/separador automático.*código: quota/);
  });
});
