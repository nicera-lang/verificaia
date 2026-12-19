/**
 * Búsqueda académica con reserva gratuita: primero OpenAlex (multidisciplinar);
 * si falla (p. ej. se agota su cupo diario gratuito) o no devuelve trabajos con
 * resumen, Europe PMC (gratuito, sin clave; sobre todo ciencias de la vida).
 * Ninguna de las dos genera costes: al agotar el cupo, la API devuelve un error.
 */
import type { Evidence } from "../core/schemas";
import type { FetchLike } from "./common";
import { searchOpenAlex } from "./openalex";
import { searchEuropePmc } from "./europepmc";

export interface AcademicResult {
  papers: Evidence[];
  /** Bases consultadas con éxito, en orden. */
  sources: string[];
  /** Bases que fallaron (sin detalles internos). */
  failed: string[];
}

export async function searchAcademic(
  englishQuery: string,
  fetchImpl: FetchLike,
  o: { openalexKey?: string; email?: string; max?: number } = {},
): Promise<AcademicResult> {
  const max = o.max ?? 3;
  const out: AcademicResult = { papers: [], sources: [], failed: [] };
  try {
    out.papers = await searchOpenAlex(englishQuery, fetchImpl, { apiKey: o.openalexKey, email: o.email, max });
    out.sources.push("OpenAlex");
  } catch {
    out.failed.push("OpenAlex");
  }
  if (out.papers.length === 0) {
    try {
      out.papers = await searchEuropePmc(englishQuery, fetchImpl, { email: o.email, max });
      out.sources.push("Europe PMC");
    } catch {
      out.failed.push("Europe PMC");
    }
  }
  return out;
}
