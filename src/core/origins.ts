/**
 * Independencia de las fuentes: agrupa evidencias que probablemente proceden
 * del MISMO origen (mismo sitio web o titulares casi idénticos, como una nota
 * de agencia copiada por varios medios). Repetirse no es verificar.
 */
import type { Evidence } from "./schemas";

const host = (u: string) => {
  try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return u; }
};
const tokens = (s: string) => new Set(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 3));
function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export function originGroups(items: Pick<Evidence, "url" | "title" | "source_name">[]): string[][] {
  const groups: { hosts: Set<string>; toks: Set<string>[]; names: string[] }[] = [];
  for (const it of items) {
    const h = host(it.url);
    const t = tokens(it.title);
    const g = groups.find((x) => x.hosts.has(h) || x.toks.some((tt) => jaccard(tt, t) >= 0.6));
    if (g) { g.hosts.add(h); g.toks.push(t); if (!g.names.includes(it.source_name)) g.names.push(it.source_name); }
    else groups.push({ hosts: new Set([h]), toks: [t], names: [it.source_name] });
  }
  return groups.map((g) => g.names);
}
