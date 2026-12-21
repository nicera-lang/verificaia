/**
 * Límite diario de uso, común a todas las instancias del Worker.
 *
 * Un único Durable Object (con almacenamiento SQLite, disponible en el plan
 * gratuito de Workers) lleva dos contadores por día:
 *   - por persona: la IP se convierte en un resumen SHA-256 con una sal
 *     aleatoria que se crea cada día y se borra al día siguiente. La IP no se
 *     guarda nunca y el resumen no se puede relacionar entre días.
 *   - global (opcional): tope de análisis al día para toda la herramienta,
 *     útil para no pasar de la cuota gratuita de IA o de un gasto previsto.
 *
 * Si el Durable Object no está configurado o falla, el Worker vuelve al
 * contador en memoria (aproximado) para no dejar la herramienta sin servicio.
 */

/** Respuesta del contador. */
export interface LimitDecision {
  allowed: boolean;
  /** Qué límite se ha alcanzado, si alguno. */
  reason?: "per_ip" | "global";
  /** Usos de esta persona hoy, contando este (si se ha permitido). */
  used: number;
}

/** Petición al contador. `ip` solo viaja dentro de Cloudflare y no se guarda. */
export interface LimitRequest {
  ip: string;
  /** Espacio del contador: "ext" (análisis), "art" (enlaces). */
  scope: string;
  perIp: number;
  /** 0 o ausente: sin tope global. */
  global?: number;
  /** Solo para pruebas. */
  today?: string;
}

/** Almacenamiento mínimo que necesita la lógica (SQLite del Durable Object o un doble de pruebas). */
export interface CounterStore {
  getSalt(day: string): string | null;
  setSalt(day: string, salt: string): void;
  get(day: string, key: string): number;
  set(day: string, key: string, value: number): void;
  /** Borra todo lo que no sea del día indicado. */
  purgeExcept(day: string): void;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function hashIp(salt: string, ip: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}|${ip}`))).slice(0, 32);
}

function newSalt(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return hex(b.buffer);
}

/** Lógica del contador, independiente de Cloudflare para poder probarla. */
export async function decide(store: CounterStore, req: LimitRequest): Promise<LimitDecision> {
  const day = req.today ?? new Date().toISOString().slice(0, 10);
  let salt = store.getSalt(day);
  if (!salt) {
    // Primer uso del día: se borran los contadores y la sal de días anteriores.
    store.purgeExcept(day);
    salt = newSalt();
    store.setSalt(day, salt);
  }
  const who = `${req.scope}:${await hashIp(salt, req.ip)}`;
  const mine = store.get(day, who);
  if (mine >= req.perIp) return { allowed: false, reason: "per_ip", used: mine };
  const globalKey = `${req.scope}:__global__`;
  const total = store.get(day, globalKey);
  if (req.global && req.global > 0 && total >= req.global) return { allowed: false, reason: "global", used: mine };
  store.set(day, who, mine + 1);
  store.set(day, globalKey, total + 1);
  return { allowed: true, used: mine + 1 };
}

/** Lo mínimo del almacenamiento SQLite de un Durable Object que se usa aquí. */
interface SqlStorage {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
}
interface DoState {
  storage: { sql: SqlStorage };
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
}

function sqlStore(sql: SqlStorage): CounterStore {
  return {
    getSalt: (day) => (sql.exec("SELECT salt FROM salts WHERE day = ?", day).toArray()[0]?.salt as string | undefined) ?? null,
    setSalt: (day, salt) => void sql.exec("INSERT OR REPLACE INTO salts (day, salt) VALUES (?, ?)", day, salt),
    get: (day, key) => Number(sql.exec("SELECT n FROM counts WHERE day = ? AND k = ?", day, key).toArray()[0]?.n ?? 0),
    set: (day, key, value) => void sql.exec("INSERT OR REPLACE INTO counts (day, k, n) VALUES (?, ?, ?)", day, key, value),
    purgeExcept: (day) => {
      sql.exec("DELETE FROM counts WHERE day <> ?", day);
      sql.exec("DELETE FROM salts WHERE day <> ?", day);
    },
  };
}

/**
 * Durable Object del límite diario. Se usa siempre la misma instancia
 * ("global"): con pocos miles de análisis al día no es un cuello de botella.
 */
export class DailyLimits {
  private store: CounterStore;
  constructor(state: DoState) {
    const sql = state.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS counts (day TEXT NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, k))");
    sql.exec("CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL)");
    this.store = sqlStore(sql);
  }

  async fetch(request: Request): Promise<Response> {
    let body: LimitRequest;
    try {
      body = (await request.json()) as LimitRequest;
    } catch {
      return new Response("bad request", { status: 400 });
    }
    if (typeof body.ip !== "string" || typeof body.scope !== "string" || !(body.perIp > 0)) {
      return new Response("bad request", { status: 400 });
    }
    // El Durable Object procesa las peticiones de una en una: el contador es exacto.
    return Response.json(await decide(this.store, { ip: body.ip, scope: body.scope, perIp: body.perIp, global: body.global }));
  }
}

/** Lo mínimo del binding de Durable Objects que usa el Worker. */
export interface LimitsNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: string, init?: RequestInit): Promise<Response> };
}

/**
 * Consulta el contador global. Devuelve null si no está configurado o falla,
 * para que el Worker use el contador en memoria.
 */
export async function checkGlobalLimit(ns: LimitsNamespace | undefined, req: LimitRequest): Promise<LimitDecision | null> {
  if (!ns) return null;
  try {
    const stub = ns.get(ns.idFromName("global"));
    const res = await stub.fetch("https://limits/check", { method: "POST", body: JSON.stringify(req), headers: { "content-type": "application/json" } });
    if (!res.ok) return null;
    const d = (await res.json()) as LimitDecision;
    return typeof d.allowed === "boolean" ? d : null;
  } catch {
    return null;
  }
}
