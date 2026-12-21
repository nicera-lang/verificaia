import { describe, expect, it } from "vitest";
import { checkGlobalLimit, DailyLimits, decide, hashIp, type CounterStore, type LimitsNamespace } from "../src/worker/limits";
import { recordMetric } from "../src/worker/metrics";
import { handleApi, type Env } from "../src/worker/index";
import { plainVerdict, withBasis } from "../src/core/verdict";

/** Almacén en memoria con la misma interfaz que el SQLite del Durable Object. */
function memStore(): CounterStore & { rows: Map<string, number>; salts: Map<string, string> } {
  const rows = new Map<string, number>();
  const salts = new Map<string, string>();
  return {
    rows, salts,
    getSalt: (d) => salts.get(d) ?? null,
    setSalt: (d, s) => void salts.set(d, s),
    get: (d, k) => rows.get(`${d}|${k}`) ?? 0,
    set: (d, k, v) => void rows.set(`${d}|${k}`, v),
    purgeExcept: (d) => {
      for (const k of [...rows.keys()]) if (!k.startsWith(`${d}|`)) rows.delete(k);
      for (const k of [...salts.keys()]) if (k !== d) salts.delete(k);
    },
  };
}

describe("2.8 · límite diario común", () => {
  it("cuenta por persona y bloquea al llegar al límite", async () => {
    const s = memStore();
    for (let i = 1; i <= 3; i++) expect(await decide(s, { ip: "1.2.3.4", scope: "ext", perIp: 3, today: "2026-12-21" })).toEqual({ allowed: true, used: i });
    expect(await decide(s, { ip: "1.2.3.4", scope: "ext", perIp: 3, today: "2026-12-21" })).toMatchObject({ allowed: false, reason: "per_ip" });
    expect((await decide(s, { ip: "5.6.7.8", scope: "ext", perIp: 3, today: "2026-12-21" })).allowed).toBe(true);
  });

  it("aplica el tope global de la herramienta", async () => {
    const s = memStore();
    expect((await decide(s, { ip: "a", scope: "ext", perIp: 10, global: 2, today: "2026-12-21" })).allowed).toBe(true);
    expect((await decide(s, { ip: "b", scope: "ext", perIp: 10, global: 2, today: "2026-12-21" })).allowed).toBe(true);
    expect(await decide(s, { ip: "c", scope: "ext", perIp: 10, global: 2, today: "2026-12-21" })).toMatchObject({ allowed: false, reason: "global" });
  });

  it("no guarda la IP y cambia la sal cada día, borrando el día anterior", async () => {
    const s = memStore();
    await decide(s, { ip: "203.0.113.7", scope: "ext", perIp: 5, today: "2026-12-21" });
    const salt1 = s.salts.get("2026-12-21");
    expect([...s.rows.keys()].join(" ")).not.toContain("203.0.113.7");
    await decide(s, { ip: "203.0.113.7", scope: "ext", perIp: 5, today: "2026-12-22" });
    expect(s.salts.has("2026-12-21")).toBe(false);
    expect([...s.rows.keys()].every((k) => k.startsWith("2026-12-22|"))).toBe(true);
    expect(s.salts.get("2026-12-22")).not.toBe(salt1);
    // El mismo IP no produce el mismo resumen en días distintos.
    expect(await hashIp(salt1!, "203.0.113.7")).not.toBe(await hashIp(s.salts.get("2026-12-22")!, "203.0.113.7"));
  });

  it("si el Durable Object falla, devuelve null para usar el contador en memoria", async () => {
    const broken: LimitsNamespace = { idFromName: () => "x", get: () => ({ fetch: async () => { throw new Error("caído"); } }) };
    expect(await checkGlobalLimit(broken, { ip: "1", scope: "ext", perIp: 1 })).toBeNull();
    expect(await checkGlobalLimit(undefined, { ip: "1", scope: "ext", perIp: 1 })).toBeNull();
  });

  it("el Worker usa el contador común y responde 429 con el tope global", async () => {
    // Durable Object simulado con SQL en memoria mínima.
    const tables = { counts: new Map<string, number>(), salts: new Map<string, string>() };
    const sql = {
      exec(q: string, ...b: unknown[]) {
        let out: Record<string, unknown>[] = [];
        if (q.startsWith("SELECT salt")) out = tables.salts.has(b[0] as string) ? [{ salt: tables.salts.get(b[0] as string) }] : [];
        else if (q.startsWith("INSERT OR REPLACE INTO salts")) tables.salts.set(b[0] as string, b[1] as string);
        else if (q.startsWith("SELECT n")) out = tables.counts.has(`${b[0]}|${b[1]}`) ? [{ n: tables.counts.get(`${b[0]}|${b[1]}`) }] : [];
        else if (q.startsWith("INSERT OR REPLACE INTO counts")) tables.counts.set(`${b[0]}|${b[1]}`, b[2] as number);
        return { toArray: () => out };
      },
    };
    const obj = new DailyLimits({ storage: { sql }, blockConcurrencyWhile: (f) => f() });
    const ns: LimitsNamespace = { idFromName: () => "global", get: () => ({ fetch: (u, init) => obj.fetch(new Request(u, init)) }) };
    const env: Env = { ASSETS: {} as Fetcher, MODE: "demo", DAILY_LIMIT_PER_IP: "50", GLOBAL_DAILY_LIMIT: "1", LIMITS: ns };
    const req = () => new Request("https://x.test/api/v1/claims/extract", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.1" }, body: JSON.stringify({ text: "El paro juvenil en España fue del 15 % en 2024.", personal_data_ack: true }) });
    expect((await handleApi(req(), env)).status).toBe(200);
    const r = await handleApi(req(), env);
    expect(r.status).toBe(429);
    expect(((await r.json()) as { code: string }).code).toBe("global_quota_exceeded");
  });
});

describe("2.8 · métricas sin contenido", () => {
  it("descarta cualquier valor que no sea una etiqueta corta", () => {
    const points: { blobs?: string[] }[] = [];
    recordMetric({ writeDataPoint: (p) => void points.push(p) }, { path: "/api/v1/claims/assess", status: 200, ms: 1200, outcome: "El paro juvenil es del 15 %", error: "llm_quota", mode: "live" });
    expect(points[0]?.blobs).toEqual(["/api/v1/claims/assess", "200", "llm_quota", "live", ""]);
  });

  it("el Worker registra un punto por petición sin texto ni IP", async () => {
    const points: { blobs?: string[]; doubles?: number[] }[] = [];
    const env: Env = { ASSETS: {} as Fetcher, MODE: "demo", DAILY_LIMIT_PER_IP: "50", METRICS: { writeDataPoint: (p) => void points.push(p) } };
    const text = "El paro juvenil en España fue del 15 % en 2024.";
    await handleApi(new Request("https://x.test/api/v1/claims/extract", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.9" }, body: JSON.stringify({ text, personal_data_ack: true }) }), env);
    expect(points).toHaveLength(1);
    const all = JSON.stringify(points);
    expect(all).not.toContain("paro");
    expect(all).not.toContain("198.51.100.9");
    expect(points[0]?.doubles?.[2]).toBe(1); // número de afirmaciones
  });
});

describe("2.8 · clave propia retirada", () => {
  it("ignora la cabecera x-mistral-key", async () => {
    const env: Env = { ASSETS: {} as Fetcher, MODE: "demo", DAILY_LIMIT_PER_IP: "50" };
    const r = await handleApi(new Request("https://x.test/api/v1/claims/extract", { method: "POST", headers: { "content-type": "application/json", "x-mistral-key": "clave-falsa" }, body: JSON.stringify({ text: "El paro juvenil en España fue del 15 % en 2024.", personal_data_ack: true }) }), env);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { versions: { mode: string } }).versions.mode).toBe("demo");
  });
});

describe("2.8 · veredicto con su base", () => {
  const base = { provisional: false, refutedBy: "factcheck" as const, extraordinary: false, sensitive: false };
  it("«Bulo» lleva quién lo desmiente, la fecha y el enlace", () => {
    const v = withBasis(plainVerdict({ ...base, label: "refuted" }), { source_name: "Maldita.es", url: "https://maldita.es/x", published_at: "2026-12-03T10:00:00Z", kind: "factcheck" });
    expect(v.basis).toEqual({ text: "Desmentido por Maldita.es", source_name: "Maldita.es", url: "https://maldita.es/x", date: "2026-12-03", kind: "factcheck" });
    expect(v.provisional).toBe(false);
  });
  it("un veredicto firme sin fuente enlazable pasa a provisional", () => {
    const v = withBasis(plainVerdict({ ...base, label: "refuted" }), null);
    expect(v.basis).toBeNull();
    expect(v.provisional).toBe(true);
  });
  it("«No verificado» no necesita base", () => {
    const v = withBasis(plainVerdict({ ...base, label: "insufficient" }), null);
    expect(v.basis).toBeNull();
    expect(v.key).toBe("no_verificado");
  });
  it("«Falso» por dato oficial usa «No coincide con»", () => {
    const v = withBasis(plainVerdict({ ...base, label: "refuted", refutedBy: "statistic" }), { source_name: "Eurostat", url: "https://ec.europa.eu/eurostat", published_at: null, kind: "statistic" });
    expect(v.basis?.text).toBe("No coincide con Eurostat");
  });
});
