import { describe, expect, it } from "vitest";
import { afterEach } from "vitest";
import { allowRequest, handleApi, setFetchForTests, verifyTurnstile, type Env } from "../src/worker/index";

const env: Env = { ASSETS: { fetch: async () => new Response("ok") } as unknown as Fetcher, MODE: "demo", DAILY_LIMIT_PER_IP: "100" };

function post(path: string, body: unknown, headers: Record<string, string> = { "content-type": "application/json" }) {
  return new Request(`https://x.test${path}`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
}

describe("API", () => {
  it("health", async () => {
    const r = await handleApi(new Request("https://x.test/api/v1/health"), env);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ status: "ok", mode: "demo" });
    expect(r.headers.get("x-correlation-id")).toMatch(/[0-9a-f-]{36}/);
  });

  it("415 si no es JSON", async () => {
    const r = await handleApi(post("/api/v1/claims/extract", "hola", { "content-type": "text/plain" }), env);
    expect(r.status).toBe(415);
    expect(r.headers.get("content-type")).toContain("application/problem+json");
  });

  it("400 si el JSON está mal formado", async () => {
    const r = await handleApi(post("/api/v1/claims/extract", "{mal"), env);
    expect(r.status).toBe(400);
  });

  it("422 sin aceptar el aviso de datos personales", async () => {
    const r = await handleApi(post("/api/v1/claims/extract", { text: "El paro juvenil fue del 15 % en 2024 en España." }), env);
    expect(r.status).toBe(422);
    const body = (await r.json()) as { errors: { field: string }[] };
    expect(body.errors.map((e) => e.field)).toContain("personal_data_ack");
  });

  it("400/422 con campos desconocidos", async () => {
    const r = await handleApi(post("/api/v1/claims/extract", { text: "El paro juvenil fue del 15 % en 2024 en España.", personal_data_ack: true, priority: "high" }), env);
    expect(r.status).toBe(422);
  });

  it("413 con texto demasiado largo", async () => {
    const r = await handleApi(post("/api/v1/claims/extract", { text: "a".repeat(20_001), personal_data_ack: true }), env);
    expect(r.status).toBe(413);
  });

  it("405 y 404", async () => {
    expect((await handleApi(new Request("https://x.test/api/v1/claims/extract"), env)).status).toBe(405);
    expect((await handleApi(new Request("https://x.test/api/v1/nada"), env)).status).toBe(404);
  });

  it("extracción válida en modo demostración", async () => {
    const r = await handleApi(post("/api/v1/claims/extract", { text: "El paro juvenil en España fue del 15 % en 2024.", personal_data_ack: true }), env);
    expect(r.status).toBe(200);
    const body = (await r.json()) as { claims: unknown[]; versions: { mode: string } };
    expect(body.claims).toHaveLength(1);
    expect(body.versions.mode).toBe("demo");
  });

  it("límite diario por IP", () => {
    for (let i = 0; i < 3; i++) expect(allowRequest("1.2.3.4", 3, "2026-12-10")).toBe(true);
    expect(allowRequest("1.2.3.4", 3, "2026-12-10")).toBe(false);
    expect(allowRequest("1.2.3.4", 3, "2026-12-11")).toBe(true);
  });
});

describe("configuración pública y anti-bots", () => {
  afterEach(() => setFetchForTests(null));
  it("config no expone secretos", async () => {
    const r = await handleApi(new Request("https://x.test/api/v1/config"), { ...env, TURNSTILE_SITE_KEY: "pub", TURNSTILE_SECRET_KEY: "secreto", MISTRAL_API_KEY: "k" });
    const body = await r.text();
    expect(r.status).toBe(200);
    expect(body).toContain('"turnstile_site_key":"pub"');
    expect(body).not.toContain("secreto");
    expect(body).not.toContain('"k"');
  });
  it("sin las dos claves, Turnstile no se exige (evita bloquear a todo el mundo)", async () => {
    expect(await verifyTurnstile(env, undefined, null)).toBe(true);
    expect(await verifyTurnstile({ ...env, TURNSTILE_SECRET_KEY: "s" }, undefined, null)).toBe(true);
  });
  it("con clave secreta, exige un token válido", async () => {
    const withTs = { ...env, TURNSTILE_SECRET_KEY: "s", TURNSTILE_SITE_KEY: "pub" };
    expect(await verifyTurnstile(withTs, undefined, null)).toBe(false);
    setFetchForTests((async () => Response.json({ success: false })) as typeof fetch);
    const r = await handleApi(post("/api/v1/claims/extract", { text: "El paro juvenil en España fue del 15 % en 2024.", personal_data_ack: true, turnstile_token: "malo" }), withTs);
    expect(r.status).toBe(403);
    setFetchForTests((async () => Response.json({ success: true })) as typeof fetch);
    const ok = await handleApi(post("/api/v1/claims/extract", { text: "El paro juvenil en España fue del 15 % en 2024.", personal_data_ack: true, turnstile_token: "bueno" }), withTs);
    expect(ok.status).toBe(200);
  });
});

describe("límite de ráfagas", () => {
  it("devuelve 429 cuando el binding de Cloudflare lo indica", async () => {
    const limited: Env = { ...env, RATE_LIMITER: { limit: async () => ({ success: false }) } };
    const r = await handleApi(post("/api/v1/claims/extract", { text: "El paro juvenil fue del 28,7 % en 2023 en España.", personal_data_ack: true }), limited);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("60");
  });
  it("si el binding falla, no bloquea", async () => {
    const broken: Env = { ...env, RATE_LIMITER: { limit: async () => { throw new Error("x"); } } };
    const r = await handleApi(post("/api/v1/claims/extract", { text: "El paro juvenil fue del 28,7 % en 2023 en España.", personal_data_ack: true }), broken);
    expect(r.status).toBe(200);
  });
});
