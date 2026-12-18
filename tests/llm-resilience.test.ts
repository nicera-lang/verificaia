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

  it("cuota agotada (429): 503 con reintento, no «error interno»", async () => {
    setFetchForTests(mistral(429) as typeof fetch);
    const r = await handleApi(extractReq(), live);
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBe("60");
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
    const r = await handleApi(new Request("https://x.test/api/v1/health?check=services"), { ...live, FACTCHECK_API_KEY: "g-key" });
    const body = (await r.json()) as { services: Record<string, { ok: boolean; status: number }> };
    expect(body.services.mistral).toMatchObject({ ok: false, status: 401 });
    expect(body.services.factcheck).toMatchObject({ ok: true, status: 200 });
    expect(JSON.stringify(body)).not.toContain("test-key");
    expect(JSON.stringify(body)).not.toContain("g-key");
  });
});
