/**
 * Validación de URL antes de descargar una página (defensa frente a SSRF).
 * En Cloudflare Workers las peticiones salen de la red de Cloudflare y no
 * alcanzan redes privadas propias, pero se valida igualmente (defensa en
 * profundidad y para poder desplegar en otros entornos).
 */

export const MAX_URL_LENGTH = 2048;

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".intranet", ".lan", ".home", ".corp", ".arpa", ".onion"];
const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata", "instance-data"]);

/** Detecta IP escritas en cualquier forma: 127.0.0.1, 2130706433, 0x7f000001, 0177.0.0.1, [::1]. */
export function isIpLiteral(host: string): boolean {
  if (host.startsWith("[") || host.includes(":")) return true;
  if (/^\d+$/.test(host)) return true;
  if (/^0x[0-9a-f]+$/i.test(host)) return true;
  if (/^[0-9a-fx.]+$/i.test(host) && host.split(".").every((p) => /^(0x[0-9a-f]+|\d+)$/i.test(p))) return true;
  return false;
}

export function validatePublicUrl(raw: string): UrlCheck {
  const input = raw.trim();
  if (input.length === 0 || input.length > MAX_URL_LENGTH) return { ok: false, reason: "La dirección está vacía o es demasiado larga." };
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: "La dirección no es válida." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, reason: "Solo se admiten direcciones http o https." };
  if (url.username || url.password) return { ok: false, reason: "No se admiten direcciones con usuario o contraseña." };
  if (url.port && url.port !== "80" && url.port !== "443") return { ok: false, reason: "Solo se admiten los puertos web estándar." };
  // URL ya convierte los nombres internacionales a punycode.
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (isIpLiteral(host)) return { ok: false, reason: "No se admiten direcciones IP; usa el nombre del sitio web." };
  if (!host.includes(".")) return { ok: false, reason: "El nombre del sitio no es público." };
  if (BLOCKED_HOSTS.has(host) || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, reason: "El nombre del sitio no es público." };
  }
  url.hash = "";
  return { ok: true, url };
}

/** Lee robots.txt y decide si una ruta está permitida para nuestro agente o para "*". */
export function robotsAllows(robotsTxt: string, path: string, agent = "ver-ia verificaia"): boolean {
  // Se respetan las normas escritas para el nombre actual (VER-IA) y para el anterior (VerificaIA).
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let current: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const line of robotsTxt.split(/\r?\n/)) {
    const clean = line.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(clean);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      lastWasAgent = false;
      if (value) current.rules.push({ allow: key === "allow", path: value });
      else if (key === "disallow") current.rules.push({ allow: true, path: "/" }); // "Disallow:" vacío = todo permitido
    } else {
      lastWasAgent = false;
    }
  }
  const specific = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.toLowerCase().includes(a)));
  const chosen = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
  const rules = chosen.flatMap((g) => g.rules);
  let best: { allow: boolean; len: number } | null = null;
  for (const r of rules) {
    const pattern = r.path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$");
    if (new RegExp(`^${pattern}`).test(path)) {
      if (!best || r.path.length > best.len || (r.path.length === best.len && r.allow)) best = { allow: r.allow, len: r.path.length };
    }
  }
  return best ? best.allow : true;
}
