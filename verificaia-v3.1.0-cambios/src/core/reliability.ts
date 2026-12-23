/**
 * Fiabilidad de cada fuente, decidida por código (no por la IA).
 *
 * Una fuente "dudosa" se muestra con esa etiqueta y NO cuenta como prueba
 * sólida: el resultado no se apoya en ella aunque diga lo mismo que otras.
 * Es una señal sobre la fuente concreta recuperada, nunca un juicio sobre
 * personas ni una lista de medios "malos".
 */
import type { Evidence } from "./schemas";

export type ReliabilityLevel = "fiable" | "dudosa";

export interface Reliability {
  level: ReliabilityLevel;
  reasons: string[];
}

/**
 * Verificadores profesionales conocidos (dominios). Revisada el 21 y el
 * 22/12/2026 contra los registros del EFCSN y de la IFCN (ver EFCSN_VERIFIED,
 * IFCN_VERIFIED y NOT_IN_REGISTRIES). Se revisa cada trimestre. Un verificador que no esté aquí se marca como dudoso para que
 * la persona compruebe quién lo publica; no significa que mienta.
 */
export const KNOWN_FACTCHECKERS = [
  "newtral.es",
  "maldita.es",
  "verifica.efe.com",
  "efe.com",
  "verificat.cat",
  "factual.afp.com",
  "factcheck.afp.com",
  "afp.com",
  "reuters.com",
  "apnews.com",
  "fullfact.org",
  "politifact.com",
  "factcheck.org",
  "correctiv.org",
  "chequeado.com",
  "colombiacheck.com",
  "lasillavacia.com",
  "ecuadorchequea.com",
  "poligrafo.sapo.pt",
  // Dominio actual de Polígrafo (desde que pasó al grupo IOL); el antiguo se mantiene.
  "poligrafo.iol.pt",
  "observador.pt",
  "pagellapolitica.it",
  "facta.news",
  "lemonde.fr",
  "leadstories.com",
  "healthfeedback.org",
  "sciencefeedback.co",
  "rtve.es",
  // Dominio reservado (RFC 2606) que usa el modo demostración.
  "example.org",
];

/** Fecha de la última revisión de la lista de verificadores contra los registros públicos. */
export const FACTCHECKERS_REVIEWED_AT = "2026-12-22";

/**
 * Dominios de la lista anterior cuya organización figura como miembro
 * verificado del EFCSN (members.efcsn.com/signatories, consultado el
 * 21/12/2026). El resto queda pendiente de contrastar con el registro de la
 * IFCN, que no se pudo leer de forma automática; no se marcan como dudosos.
 */
export const EFCSN_VERIFIED = [
  "newtral.es", "maldita.es", "verifica.efe.com", "efe.com", "verificat.cat",
  "factual.afp.com", "factcheck.afp.com", "afp.com", "correctiv.org", "fullfact.org",
  "facta.news", "pagellapolitica.it", "poligrafo.sapo.pt", "poligrafo.iol.pt", "leadstories.com",
  "sciencefeedback.co", "healthfeedback.org",
];

/**
 * Organizaciones de la lista con verificación activa en la IFCN
 * (ifcncodeofprinciples.poynter.org/signatories, consultado el 22/12/2026).
 * Maldita.es y Science Feedback no figuran ahora en la IFCN, pero sí en el EFCSN.
 * ColombiaCheck, Observador, Le Monde (Les Décodeurs) y RTVE Verifica no figuran
 * en ninguno de los dos registros: se decidirá tras la evaluación con 300 casos
 * si siguen en la lista (cambiarlo antes alteraría la medición).
 */
export const IFCN_VERIFIED = [
  "newtral.es", "verifica.efe.com", "efe.com", "verificat.cat", "factual.afp.com", "factcheck.afp.com", "afp.com",
  "poligrafo.sapo.pt", "poligrafo.iol.pt", "facta.news", "pagellapolitica.it", "correctiv.org", "fullfact.org", "leadstories.com",
  "reuters.com", "apnews.com", "politifact.com", "factcheck.org", "chequeado.com", "lasillavacia.com", "ecuadorchequea.com",
];
export const NOT_IN_REGISTRIES = ["colombiacheck.com", "observador.pt", "lemonde.fr", "rtve.es"];

/** Tipos de publicación con poco peso como prueba por sí solos. */
const WEAK_SCIENTIFIC_TYPES = ["Case Reports", "Letter", "Comment", "Editorial", "Preprint", "News", "Published Erratum"];
const RETRACTED = ["Retracted Publication", "Retraction of Publication"];
const STRONG_SCIENTIFIC_TYPES = ["Meta-Analysis", "Systematic Review", "Randomized Controlled Trial", "Practice Guideline", "Guideline", "Review", "Observational Study", "Clinical Trial"];

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** ¿La página es de un verificador profesional conocido? (para avisar al analizar su enlace). */
export function isKnownFactcheckerUrl(url: string): boolean {
  const host = hostOf(url);
  return !!host && host !== "example.org" && KNOWN_FACTCHECKERS.some((d) => hostMatches(host, d));
}

export function assessSource(e: Evidence): Reliability {
  const reasons: string[] = [];
  const host = hostOf(e.url);

  if (!host) return { level: "dudosa", reasons: ["La dirección de la fuente no es válida."] };
  if (!e.url.startsWith("https://")) reasons.push("La fuente no usa una conexión segura (https).");

  if (e.kind === "statistic") {
    return reasons.length ? { level: "dudosa", reasons } : { level: "fiable", reasons: ["Organismo estadístico oficial."] };
  }

  if (e.kind === "news") {
    return reasons.length ? { level: "dudosa", reasons } : { level: "fiable", reasons: ["Medio de comunicación: no se valora por su reputación; su titular solo indica que se ha publicado."] };
  }
  if (e.kind === "reference") {
    return { level: "fiable", reasons: ["Obra de referencia colaborativa: solo se usa como contexto."] };
  }

  if (e.kind === "scientific") {
    const types = e.pub_types ?? [];
    if (types.some((t) => RETRACTED.includes(t))) reasons.push("El artículo ha sido retractado.");
    else if (types.some((t) => WEAK_SCIENTIFIC_TYPES.includes(t)) && !types.some((t) => STRONG_SCIENTIFIC_TYPES.includes(t))) {
      reasons.push("Es un caso aislado, una carta, un editorial o un preprint: tiene poco peso como prueba.");
    }
    return reasons.length ? { level: "dudosa", reasons } : { level: "fiable", reasons: ["Artículo académico indexado (PubMed, OpenAlex o Europe PMC)."] };
  }

  // Verificaciones previas (ClaimReview): cualquier web puede publicarlas.
  if (!KNOWN_FACTCHECKERS.some((d) => hostMatches(host, d))) {
    reasons.push(`«${e.source_name}» no está entre los verificadores profesionales que reconoce VER-ÍA: comprueba quién lo publica.`);
  }
  if (!e.published_at) reasons.push("La verificación no indica fecha de publicación.");
  if (!e.rating) reasons.push("La verificación no indica una conclusión clara.");
  return reasons.length ? { level: "dudosa", reasons } : { level: "fiable", reasons: ["Verificador profesional reconocido."] };
}

export function isDoubtful(e: Evidence): boolean {
  return assessSource(e).level === "dudosa";
}
