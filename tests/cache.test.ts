import { describe, expect, it } from "vitest";
import { clearPublicCache, withPublicCache } from "../src/worker/cache";

describe("caché de fuentes públicas", () => {
  it("reutiliza respuestas GET de Eurostat y caduca a las 6 h", async () => {
    clearPublicCache();
    let calls = 0;
    let t = 0;
    const f = withPublicCache((async () => { calls++; return new Response("{\"v\":1}", { headers: { "content-type": "application/json" } }); }) as typeof fetch, () => t);
    const url = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/une_rt_a?geo=ES";
    expect(await (await f(url)).json()).toEqual({ v: 1 });
    const second = await f(url);
    expect(second.headers.get("x-verificaia-cache")).toBe("hit");
    expect(calls).toBe(1);
    t = 6 * 3600_000 + 1;
    await f(url);
    expect(calls).toBe(2);
  });
  it("no guarda peticiones POST, errores ni otros sitios (p. ej., la IA)", async () => {
    clearPublicCache();
    let calls = 0;
    const f = withPublicCache((async () => { calls++; return new Response("x", { status: calls === 1 ? 500 : 200 }); }) as typeof fetch);
    await f("https://ec.europa.eu/a"); // 500: no se guarda
    await f("https://ec.europa.eu/a");
    await f("https://api.mistral.ai/v1/chat/completions", { method: "POST", body: "{}" });
    await f("https://api.mistral.ai/v1/models");
    expect(calls).toBe(4);
  });
});
