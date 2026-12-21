import { describe, expect, it } from "vitest";
import { handleApi, type Env } from "../src/worker/index";

const body = JSON.stringify({ text: "El paro juvenil en España fue del 15 % en 2024 según el INE.", personal_data_ack: true });
const claims = { claims: [{ quote: "El paro juvenil en España fue del 15 % en 2024", normalized_claim: "El paro juvenil en España fue del 15 % en 2024", claim_type: "statistic", checkworthy: true, entities: [], time: "2024", place: "España", metric: "paro juvenil", value: "15 %" }] };
const req = () => new Request("https://x.test/api/v1/claims/extract", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.20" }, body });

function env(run: (model: string) => unknown, extra: Partial<Env> = {}): { env: Env; models: string[] } {
  const models: string[] = [];
  const AI = { run: async (model: string) => { models.push(model); return run(model); } };
  return { models, env: { ASSETS: {} as Fetcher, MODE: "live", DAILY_LIMIT_PER_IP: "50", AI: AI as unknown as Env["AI"], ...extra } };
}

describe("2.9 · modelo de reserva de Workers AI", () => {
  it("si el modelo principal falla (p. ej., retirado), responde el de reserva", async () => {
    const { env: e, models } = env((m) => {
      if (m.includes("llama")) throw new Error("5007: No such model @cf/meta/llama-3.1-8b-instruct-fp8-fast");
      return { choices: [{ message: { content: JSON.stringify(claims) } }] };
    });
    const r = await handleApi(req(), e);
    expect(r.status).toBe(200);
    expect(models.some((m) => m.includes("gemma-4"))).toBe(true);
    expect(((await r.json()) as { claims: unknown[] }).claims.length).toBeGreaterThan(0);
  });

  it("con el principal funcionando, no se llama a la reserva", async () => {
    const { env: e, models } = env(() => ({ response: claims }));
    expect((await handleApi(req(), e)).status).toBe(200);
    expect(models.every((m) => m.includes("llama"))).toBe(true);
  });

  it("AI_MODEL_FALLBACK=none desactiva la reserva", async () => {
    const { env: e, models } = env(() => { throw new Error("5007: No such model"); }, { AI_MODEL_FALLBACK: "none" });
    await handleApi(req(), e);
    expect(models.some((m) => m.includes("gemma"))).toBe(false);
  });
});

describe("2.11.1 · marca de contenido generado con IA", () => {
  it("las respuestas del análisis llevan la cabecera x-ai-generated", async () => {
    const e: Env = { ASSETS: {} as Fetcher, MODE: "demo", DAILY_LIMIT_PER_IP: "50" };
    const r = await handleApi(new Request("https://x.test/api/v1/claims/extract", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.30" }, body }), e);
    expect(r.headers.get("x-ai-generated")).toBe("true");
  });
});
