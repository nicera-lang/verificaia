/**
 * Independencia de las fuentes: agrupa evidencias que probablemente proceden
 * del MISMO origen. Repetirse no es verificar.
 *
 * Señales (3.3), todas con metadatos que ya se tienen (dirección, titular,
 * fragmento y nombre de la fuente):
 * - mismo sitio web (también subdominios del mismo dominio: verifica.efe.com y efe.com);
 * - titulares casi idénticos (nota de agencia copiada por varios medios);
 * - la misma agencia firmando el texto («(EFE)», «Europa Press», «AFP», «Reuters»…);
 * - una nota de prensa o un comunicado con el mismo titular aproximado;
 * - el mismo arranque literal del texto (la entradilla copiada).
 * Una investigación propia de un medio distinto, sin estas señales, cuenta aparte.
 */
import type { Evidence } from "./schemas";

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const host = (u: string) => {
  try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return u; }
};
/** Dominio registrable aproximado (sin lista pública de sufijos): efe.com, bbc.co.uk. */
export function baseDomain(u: string): string {
  const parts = host(u).split(".");
  if (parts.length <= 2) return parts.join(".");
  const sld = parts[parts.length - 2] ?? "";
  const tld = parts[parts.length - 1] ?? "";
  const n = tld.length === 2 && /^(co|com|org|gob|gov|net|ac|edu)$/.test(sld) ? 3 : 2;
  return parts.slice(-n).join(".");
}
const tokens = (s: string) => new Set(norm(s).split(/[^a-z0-9]+/).filter((w) => w.length > 3));
function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

const AGENCIES: [RegExp, string][] = [
  [/\(efe\)|\befe\s*[.-]|\bagencia efe\b/, "EFE"],
  [/\beuropa press\b|\(ep\)/, "Europa Press"],
  [/\(afp\)|\bafp\s*[.-]|\bagence france[- ]presse\b/, "AFP"],
  [/\(reuters\)|\breuters\s*[.-]/, "Reuters"],
  [/\(ap\)|\bassociated press\b/, "AP"],
  [/\bservimedia\b/, "Servimedia"],
  [/\bcolpisa\b/, "Colpisa"],
];
/** Agencia que firma el texto, si se reconoce. */
export function agencyOf(text: string): string | null {
  const t = norm(text);
  return AGENCIES.find(([rx]) => rx.test(t))?.[1] ?? null;
}
const PRESS_RELEASE_RX = /\b(nota de prensa|comunicado( de prensa)?|press release|ha informado en un comunicado|segun ha informado)\b/;
/** Arranque literal del texto (las 10 primeras palabras), para detectar entradillas copiadas. */
const lead = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(Boolean).slice(0, 10).join(" ");

type Item = Pick<Evidence, "url" | "title" | "source_name"> & { fragment?: string; kind?: Evidence["kind"] };

interface Group { domains: Set<string>; toks: Set<string>[]; agencies: Set<string>; leads: Set<string>; press: boolean; names: string[] }

export function originGroups(items: Item[]): string[][] {
  const groups: Group[] = [];
  for (const it of items) {
    const d = baseDomain(it.url);
    const t = tokens(it.title);
    const text = `${it.title} ${it.fragment ?? ""}`;
    const ag = agencyOf(text);
    const press = PRESS_RELEASE_RX.test(norm(text));
    // Solo el texto libre de prensa: los fragmentos de verificadores y estadísticas siguen
    // una plantilla común y empezarían igual aunque procedan de fuentes independientes.
    const ld = (it.kind === undefined || it.kind === "news") && (it.fragment ?? "").length >= 60 ? lead(it.fragment ?? "") : "";
    const g = groups.find((x) =>
      x.domains.has(d)
      || x.toks.some((tt) => jaccard(tt, t) >= 0.6)
      || (!!ag && x.agencies.has(ag))
      || (press && x.press && x.toks.some((tt) => jaccard(tt, t) >= 0.4))
      || (!!ld && x.leads.has(ld)));
    if (g) {
      g.domains.add(d); g.toks.push(t); if (ag) g.agencies.add(ag); if (ld) g.leads.add(ld); g.press ||= press;
      if (!g.names.includes(it.source_name)) g.names.push(it.source_name);
    } else groups.push({ domains: new Set([d]), toks: [t], agencies: new Set(ag ? [ag] : []), leads: new Set(ld ? [ld] : []), press, names: [it.source_name] });
  }
  return groups.map((g) => g.names);
}
