/**
 * Triangulación (3.2): resume qué tipos de fuente independientes se consultaron
 * para una afirmación y qué dice cada uno. Una conclusión es más fiable cuando
 * varios tipos de fuente distintos (verificadores, datos oficiales, ciencia,
 * prensa, obras de referencia) coinciden, y menos cuando solo se pronuncia uno
 * o cuando se contradicen. No es una puntuación: es una descripción auditable.
 */
import type { ReadEvidence } from "./rules";
import { originGroups } from "./origins";
import { assessSource } from "./reliability";

export type Family = "verificadores" | "datos_oficiales" | "ciencia" | "prensa" | "referencia";

export const FAMILY_LABEL: Record<Family, string> = {
  verificadores: "Verificadores profesionales",
  datos_oficiales: "Datos oficiales (INE, Eurostat)",
  ciencia: "Literatura científica",
  prensa: "Prensa",
  referencia: "Obras de referencia",
};

export interface FamilyView {
  family: Family;
  label: string;
  /** consultada con resultados, sin resultados, con error o no aplicable a esta afirmación. */
  status: "con_resultados" | "sin_resultados" | "error" | "no_consultada";
  supports: number;
  contradicts: number;
  /** Orígenes independientes que se pronuncian (dos medios del mismo grupo cuentan como uno). */
  independent: number;
  sources: string[];
}

export interface TriangulationView {
  families: FamilyView[];
  agreeing: Family[];
  opposing: Family[];
  direction: "apoya" | "contradice" | "dividida" | "ninguna";
  summary: string;
}

interface Check { service: string; status: string }

function familyOfService(service: string): Family | null {
  const s = service.toLowerCase();
  if (/fact check|verificaciones publicadas|verificadores/.test(s)) return "verificadores";
  if (/eurostat|\bine\b/.test(s)) return "datos_oficiales";
  if (/pubmed|europe pmc|openalex|literatura científica|bases académicas/.test(s)) return "ciencia";
  if (/gdelt|prensa/.test(s)) return "prensa";
  if (/wikipedia|referencia/.test(s)) return "referencia";
  return null;
}

function familyOfEvidence(kind: ReadEvidence["evidence"]["kind"]): Family {
  if (kind === "factcheck") return "verificadores";
  if (kind === "statistic") return "datos_oficiales";
  if (kind === "scientific") return "ciencia";
  if (kind === "news") return "prensa";
  return "referencia";
}

const ORDER: Family[] = ["verificadores", "datos_oficiales", "ciencia", "prensa", "referencia"];

export function triangulate(readings: ReadEvidence[], checks: Check[]): TriangulationView {
  const families: FamilyView[] = ORDER.map((family) => {
    const own = readings.filter((r) => familyOfEvidence(r.evidence.kind) === family);
    const sayers = own.filter((r) => (r.stance === "supports" || r.stance === "contradicts") && (r.quote_valid || r.evidence.kind === "statistic") && r.same_claim !== "different" && !r.mismatch?.length && assessSource(r.evidence).level === "fiable");
    const statuses = checks.filter((c) => familyOfService(c.service) === family).map((c) => c.status);
    const status: FamilyView["status"] = own.length || statuses.includes("con_resultados") ? "con_resultados"
      : statuses.includes("sin_resultados") ? "sin_resultados"
      : statuses.some((x) => x === "error" || x === "limite") ? "error" : "no_consultada";
    return {
      family, label: FAMILY_LABEL[family], status,
      supports: sayers.filter((r) => r.stance === "supports").length,
      contradicts: sayers.filter((r) => r.stance === "contradicts").length,
      independent: originGroups(sayers.map((r) => r.evidence)).length,
      sources: [...new Set(sayers.map((r) => r.evidence.source_name))].slice(0, 4),
    };
  });
  const agreeingFor = families.filter((f) => f.supports > 0 && f.contradicts === 0).map((f) => f.family);
  const agreeingAgainst = families.filter((f) => f.contradicts > 0 && f.supports === 0).map((f) => f.family);
  const consulted = families.filter((f) => f.status !== "no_consultada").length;
  let direction: TriangulationView["direction"] = "ninguna";
  let agreeing: Family[] = [];
  let opposing: Family[] = [];
  if (agreeingFor.length && agreeingAgainst.length) { direction = "dividida"; agreeing = agreeingFor; opposing = agreeingAgainst; }
  else if (agreeingAgainst.length) { direction = "contradice"; agreeing = agreeingAgainst; }
  else if (agreeingFor.length) { direction = "apoya"; agreeing = agreeingFor; }
  const names = (fs: Family[]) => fs.map((f) => FAMILY_LABEL[f].toLowerCase()).join(", ");
  const verb = direction === "apoya" ? "la apoyan" : "la contradicen";
  const summary = direction === "ninguna"
    ? `Se consultaron ${consulted} ${consulted === 1 ? "tipo de fuente" : "tipos de fuente"} y ninguna se pronuncia con claridad sobre esta afirmación.`
    : direction === "dividida"
      ? `Las fuentes no coinciden: ${names(agreeingFor)} la apoyan, pero ${names(agreeingAgainst)} la contradicen. Revisa cada una.`
      : agreeing.length >= 2
        ? `Coinciden ${agreeing.length} tipos de fuente independientes (${names(agreeing)}): ${verb}.`
        : `Solo un tipo de fuente se pronuncia (${names(agreeing)}): ${verb}. Las demás fuentes consultadas no dicen nada; conviene contrastarlo.`;
  return { families, agreeing, opposing, direction, summary };
}
