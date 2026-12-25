/**
 * Correspondencia de proposiciones (3.3).
 *
 * Compara, sin IA, la afirmación de la persona con la frase que revisó una fuente
 * (normalmente un verificador) y enumera las diferencias que cambian lo que se
 * afirma: polaridad (incluida la doble negación), cantidades y unidades, fechas,
 * lugares, condiciones y modalidad. Si hay alguna, la fuente trata un asunto
 * parecido pero no la misma proposición: sirve de contexto, nunca de prueba directa.
 *
 * Es deliberadamente conservador: ante la duda declara la diferencia, porque una
 * coincidencia falsa traslada la conclusión de otra afirmación.
 */
import { parseSpanishNumber } from "./statistics";

export type DifferenceKind = "polaridad" | "cantidad" | "unidad" | "aproximacion" | "fecha" | "lugar" | "sujeto" | "alcance" | "condicion" | "modalidad" | "evidencia" | "confirmacion";

/** Diferencias que cambian el HECHO (otro acontecimiento); el resto cambian su alcance o su certeza. */
export const ESSENTIAL: ReadonlySet<DifferenceKind> = new Set(["polaridad", "cantidad", "unidad", "fecha", "lugar", "sujeto", "evidencia"]);

export interface PropositionDifference {
  kind: DifferenceKind;
  detail: string;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Negadores. «ningún/nada/nadie» tras un negador es concordancia negativa del
// castellano («no tiene ningún efecto» es una sola negación).
const NEGATOR_RX = /\b(no|nunca|jamas|tampoco|not|never)\b|n't\b|\bes falso que\b|\bno es (cierto|verdad) que\b/g;
const CONCORD_RX = /\b(ningun[oa]?|nada|nadie|ninguna?s?|ni)\b/g;

/** Número de negaciones efectivas de la frase (la paridad da la polaridad). */
export function negationCount(text: string): number {
  const t = norm(text).replace(/\bno es (cierto|verdad) que\b/g, " NEGQ ").replace(/\bes falso que\b/g, " NEGQ ");
  const negs = [...t.matchAll(/\bNEGQ\b/g)].length + [...t.replace(/NEGQ/g, " ").matchAll(NEGATOR_RX)].length;
  // «ninguno» sin negador delante también niega («ningún estudio lo prueba»).
  const concord = [...t.matchAll(CONCORD_RX)].length;
  return negs > 0 ? negs : concord > 0 ? 1 : 0;
}

/** true si la frase es, en conjunto, negativa (número impar de negaciones). */
export const isNegative = (text: string) => negationCount(text) % 2 === 1;

interface Quantity { value: number; unit: "%" | "pp" | "x" | "abs"; raw: string }

const YEAR_RX = /\b(19[5-9]\d|20[0-4]\d)\b/g;
const NUM_RX = /(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)\s*(%|por ?ciento|puntos?( porcentuales)?|p\.? ?p\.?|veces|millones|millón|mil(?![a-z]))?/gi;
const SCALE: Record<string, number> = { millones: 1e6, "millón": 1e6, mil: 1e3 };

/** Cantidades de la frase (sin años sueltos), con su unidad. */
export function quantities(text: string): Quantity[] {
  const out: Quantity[] = [];
  const t = text.replace(YEAR_RX, " ");
  for (const m of t.matchAll(NUM_RX)) {
    const v = parseSpanishNumber(m[1] ?? "");
    if (v === null) continue;
    const u = norm(m[2] ?? "").trim();
    const unit: Quantity["unit"] = /^(%|por ?ciento)$/.test(u) ? "%" : /^(punto|p\.? ?p)/.test(u) ? "pp" : u === "veces" ? "x" : "abs";
    out.push({ value: v * (SCALE[u] ?? 1), unit, raw: m[0].trim() });
  }
  return out;
}

/** Años mencionados. */
export const years = (text: string) => new Set([...text.matchAll(YEAR_RX)].map((m) => m[1]));

const PLACES: [RegExp, string][] = [
  [/\bespan[ao]l[ae]?s?\b|\bespana\b/, "España"],
  [/\bandaluc/, "Andalucía"], [/\bcatalu|\bcatalan/, "Cataluña"], [/\bmadrid\b|\bmadrilen/, "Madrid"],
  [/\bvalencia/, "C. Valenciana"], [/\bgalicia|\bgalleg/, "Galicia"], [/\bpais vasco\b|\beuskadi\b|\bvasc[oa]s?\b/, "País Vasco"],
  [/\bextremadura|\bextremen/, "Extremadura"], [/\bcanarias|\bcanari[oa]s\b/, "Canarias"], [/\baragon/, "Aragón"],
  [/\basturias/, "Asturias"], [/\bcastilla y leon\b/, "Castilla y León"], [/\bcastilla[- ]la mancha\b/, "Castilla-La Mancha"],
  [/\bmurcia/, "Murcia"], [/\bnavarra/, "Navarra"], [/\bbaleares|\bmallorca/, "Baleares"], [/\bcantabria/, "Cantabria"],
  [/\bla rioja\b/, "La Rioja"], [/\bceuta\b/, "Ceuta"], [/\bmelilla\b/, "Melilla"],
  [/\bfrancia\b|\bfrances[ae]?s?\b/, "Francia"], [/\balemania\b|\baleman[ae]?s?\b/, "Alemania"], [/\bitalia\b|\bitalian[oa]s?\b/, "Italia"],
  [/\bportugal\b|\bportugues[ae]?s?\b/, "Portugal"], [/\breino unido\b|\bbritanic/, "Reino Unido"], [/\bsuiza\b|\bsuiz[oa]s?\b/, "Suiza"],
  [/\bestados unidos\b|\beeuu\b|\bee\.uu\b|\bestadounidense/, "EE. UU."], [/\bmexico\b|\bmexican/, "México"], [/\bargentin/, "Argentina"],
  [/\bchile\b|\bchilen/, "Chile"], [/\bcolombia/, "Colombia"], [/\bperu\b|\bperuan/, "Perú"], [/\bvenezuel/, "Venezuela"],
  [/\bchina\b|\bchin[oa]s\b/, "China"], [/\brusia\b|\brus[oa]s\b/, "Rusia"], [/\bucrania|\bucranian/, "Ucrania"],
  [/\bmarruecos\b|\bmarroqu/, "Marruecos"],
  [/\baustrali/, "Australia"], [/\bjapon\b|\bjapones/, "Japón"], [/\bindia\b|\bindi[oa]s\b/, "India"], [/\bbrasil/, "Brasil"],
  [/\bcanada\b|\bcanadiense/, "Canadá"], [/\bjamaica/, "Jamaica"], [/\bcuba\b|\bcuban[oa]s?\b/, "Cuba"], [/\bisrael/, "Israel"],
  [/\bpalestin|\bgaza\b/, "Palestina"], [/\biran\b|\birani/, "Irán"], [/\bturqui|\bturc[oa]s?\b/, "Turquía"], [/\bgrecia\b|\bgrieg[oa]s?\b/, "Grecia"],
  [/\bholanda\b|\bpaises bajos\b|\bneerlandes/, "Países Bajos"], [/\bbelgica\b|\bbelga/, "Bélgica"], [/\bsuecia\b|\bsuec[oa]s?\b/, "Suecia"],
  [/\bnoruega/, "Noruega"], [/\bpolonia\b|\bpolac[oa]s?\b/, "Polonia"], [/\birlanda\b|\birlandes/, "Irlanda"], [/\bafrica\b|\bafrican/, "África"],
  [/\bmerida\b/, "Mérida"], [/\bbadajoz\b/, "Badajoz"], [/\bcaceres\b/, "Cáceres"], [/\bplasencia\b/, "Plasencia"], [/\bsevilla\b/, "Sevilla"],
  [/\bbarcelona\b/, "Barcelona"], [/\bbilbao\b/, "Bilbao"], [/\bzaragoza\b/, "Zaragoza"], [/\bmalaga\b/, "Málaga"], [/\bgranada\b/, "Granada"],
  [/\bcordoba\b/, "Córdoba"], [/\balicante\b/, "Alicante"], [/\bsalamanca\b/, "Salamanca"], [/\bvalladolid\b/, "Valladolid"], [/\bvigo\b/, "Vigo"],
  [/\bsan sebastian\b|\bdonostia\b/, "San Sebastián"], [/\bpamplona\b/, "Pamplona"], [/\bsantander\b/, "Santander"], [/\boviedo\b|\bgijon\b/, "Asturias (ciudad)"], [/\bunion europea\b|\bla ue\b|\beuropa\b|\beurope[oa]s?\b/, "Europa/UE"],
];

/** Lugares reconocidos en la frase. */
export function places(text: string): Set<string> {
  const t = norm(text);
  return new Set(PLACES.filter(([rx]) => rx.test(t)).map(([, n]) => n));
}

const CONDITION_RX = /\b(si|solo|solamente|unicamente|siempre que|en caso de|salvo|excepto|a partir de|hasta que|mientras)\b/;
const MODAL_RX = /\b(podria[n]?|puede[n]?|pueda[n]?|quiza[s]?|posiblemente|probablemente|supuestamente|presuntamente|al parecer|sugiere[n]?|se cree|se dice|might|may|could|possibly|allegedly)\b/;

// Alcance: todos / algunos / ninguno / la mayoría / un caso.
const SCOPE: [RegExp, string][] = [
  [/\b(todos|todas|siempre|cualquier|universal\w*)\b/, "todos"],
  [/\b(la mayoria|casi todos|casi todas|mayoritariamente)\b/, "la mayoría"],
  [/\b(algunos|algunas|ciertos|ciertas|a veces|en ocasiones|parte de)\b/, "algunos"],
];
const scopeOf = (t: string) => SCOPE.find(([rx]) => rx.test(t))?.[1] ?? null;
// Cifras aproximadas o como límite: «hasta un 20 %», «más de», «casi», «al menos».
const APPROX_RX = /\b(hasta|mas de|menos de|casi|al menos|cerca de|alrededor de|unos|unas|aproximadamente|en torno a)\s+(un|una|el|la)?\s*\d/;
// «No hay pruebas de X» (ausencia de evidencia) frente a «está demostrado que no X».
const NO_EVIDENCE_RX = /\b(no (hay|existe[n]?) (pruebas|evidencia\w*|datos|estudios)|no se ha (demostrado|probado|comprobado)|no ha[n]? demostrado|sin pruebas|falta[n]? (pruebas|evidencias))\b/;
const EVIDENCE_OF_ABSENCE_RX = /\b((esta|queda|se ha) (demostrado|probado|comprobado) que no|(hay|existen) (pruebas|evidencia\w*) de que no|descartad[oa]|se descarta)\b/;
// Avistamiento o testimonio frente a confirmación.
const SIGHTING_RX = /\b(fue visto|fueron vistos|ha sido visto|han sido vistos|avistad\w*|avistamiento|dice[n]? haber visto|asegura[n]? haber visto|testigos|grabad[oa] por|un video muestra|un vídeo muestra)\b/;
const CONFIRMED_RX = /\b(se ha confirmado|confirma[n]?|ha confirmado|han confirmado|confirmad[oa] la presencia|constatad[oa]|se ha verificado)\b/;

// Nombres propios (posibles sujetos): palabras con mayúscula que no abren la frase y no son lugares.
const NAME_STOP = new Set(["El", "La", "Los", "Las", "Un", "Una", "En", "Según", "No", "Es", "Se", "Ya", "Hoy", "Este", "Esta", "Gobierno", "Estado", "Ministerio", "Congreso", "Senado", "Ayuntamiento"]);
export function names(text: string): Set<string> {
  const out = new Set<string>();
  const parts = text.split(/(?<=[.!?¿¡:;«"]\s*)|\n/);
  for (const part of parts) {
    const words = part.trim().split(/\s+/);
    words.forEach((w, i) => {
      const clean = w.replace(/[^\p{L}\p{N}-]/gu, "");
      if (i === 0 || clean.length < 3 || NAME_STOP.has(clean)) return;
      if (/^\p{Lu}[\p{Ll}\p{Lu}-]+$/u.test(clean) && !places(clean).size) out.add(norm(clean));
    });
  }
  return out;
}

/** Diferencias entre dos proposiciones. Lista vacía: tratan lo mismo en estos aspectos. */
export function compareProposition(claim: string, other: string): PropositionDifference[] {
  const diffs: PropositionDifference[] = [];
  if (isNegative(claim) !== isNegative(other)) {
    diffs.push({ kind: "polaridad", detail: isNegative(claim) ? "La afirmación niega lo que la fuente revisa en positivo." : "La fuente revisa la versión negada de la afirmación." });
  }
  const qa = quantities(claim);
  const qb = quantities(other);
  if (qa.length && qb.length) {
    const close = (x: Quantity, y: Quantity) => Math.abs(x.value - y.value) <= Math.max(0.01 * Math.abs(y.value), 1e-9);
    const missing = qa.filter((x) => !qb.some((y) => close(x, y)));
    if (missing.length) diffs.push({ kind: "cantidad", detail: `Cifras distintas: «${missing.map((m) => m.raw).join(", ")}» no aparece en lo revisado («${qb.map((m) => m.raw).join(", ")}»).` });
    else {
      const unitClash = qa.find((x) => qb.some((y) => close(x, y) && x.unit !== y.unit && (x.unit === "%" || x.unit === "pp") && (y.unit === "%" || y.unit === "pp")));
      if (unitClash) diffs.push({ kind: "unidad", detail: "Una habla de porcentaje y la otra de puntos porcentuales: no es la misma magnitud." });
    }
  }
  const ya = years(claim);
  const yb = years(other);
  if (ya.size && yb.size && ![...ya].some((y) => yb.has(y))) diffs.push({ kind: "fecha", detail: `Periodos distintos: ${[...ya].join(", ")} frente a ${[...yb].join(", ")}.` });
  const pa = places(claim);
  const pb = places(other);
  if (pa.size && pb.size && ![...pa].some((p) => pb.has(p))) diffs.push({ kind: "lugar", detail: `Lugares distintos: ${[...pa].join(", ")} frente a ${[...pb].join(", ")}.` });
  // Sujeto: si las dos nombran a alguien (o algo con nombre propio) y no coinciden en nadie.
  const na = names(claim);
  const nb = names(other);
  if (na.size && nb.size && ![...na].some((n) => nb.has(n))) diffs.push({ kind: "sujeto", detail: `Protagonistas distintos: ${[...na].join(", ")} frente a ${[...nb].join(", ")}.` });
  const sa = scopeOf(norm(claim));
  const sb = scopeOf(norm(other));
  if (sa !== sb && (sa || sb)) diffs.push({ kind: "alcance", detail: `Alcance distinto: ${sa ?? "sin cuantificar"} frente a ${sb ?? "sin cuantificar"}.` });
  if (qa.length && qb.length && APPROX_RX.test(norm(claim)) !== APPROX_RX.test(norm(other))) {
    diffs.push({ kind: "aproximacion", detail: "Una cifra es exacta y la otra es un límite o una aproximación («hasta», «más de», «casi»…)." });
  }
  const ea = NO_EVIDENCE_RX.test(norm(claim)) ? "ausencia" : EVIDENCE_OF_ABSENCE_RX.test(norm(claim)) ? "prueba_contraria" : null;
  const eb = NO_EVIDENCE_RX.test(norm(other)) ? "ausencia" : EVIDENCE_OF_ABSENCE_RX.test(norm(other)) ? "prueba_contraria" : null;
  if (ea && eb && ea !== eb) diffs.push({ kind: "evidencia", detail: "«No hay pruebas de que ocurra» no es lo mismo que «hay pruebas de que no ocurre»." });
  const ka = SIGHTING_RX.test(norm(claim)) ? "testimonio" : CONFIRMED_RX.test(norm(claim)) ? "confirmado" : null;
  const kb = SIGHTING_RX.test(norm(other)) ? "testimonio" : CONFIRMED_RX.test(norm(other)) ? "confirmado" : null;
  if (ka && kb && ka !== kb) diffs.push({ kind: "confirmacion", detail: "Un avistamiento o un testimonio no equivale a una presencia confirmada." });
  const ca = CONDITION_RX.test(norm(claim));
  const cb = CONDITION_RX.test(norm(other));
  if (ca !== cb) diffs.push({ kind: "condicion", detail: ca ? "La afirmación añade una condición que lo revisado no tiene." : "Lo revisado se refiere a un caso condicionado que la afirmación no menciona." });
  const ma = MODAL_RX.test(norm(claim));
  const mb = MODAL_RX.test(norm(other));
  if (ma !== mb) diffs.push({ kind: "modalidad", detail: ma ? "La afirmación es una posibilidad («puede», «podría»…) y lo revisado es categórico." : "Lo revisado es una posibilidad y la afirmación es categórica." });
  return diffs;
}

/** Texto breve para la explicación al usuario. */
export const describeDifferences = (d: PropositionDifference[]) => d.map((x) => x.detail).join(" ");

export type MatchLevel = "exacta" | "sustancial" | "parcial" | "tematica" | "incorrecta";

export const MATCH_TEXT: Record<MatchLevel, string> = {
  exacta: "Coincidencia exacta: trata la misma afirmación",
  sustancial: "Coincidencia sustancial: el mismo hecho, con diferencias menores",
  parcial: "Coincidencia parcial: solo una parte o con otro alcance o certeza",
  tematica: "Coincidencia temática: mismo tema, no verifica la afirmación",
  incorrecta: "Otro hecho: cambia la fecha, el lugar, el protagonista, la cifra o el sentido",
};

/**
 * Nivel de coincidencia entre la afirmación y lo que trata la fuente (3.4).
 * `overlap` es la proporción de palabras con contenido compartidas y `coverage` la
 * parte de la afirmación que aparece en la fuente (los calcula factcheck-match).
 * Solo «exacta» y «sustancial» pueden servir de respaldo directo.
 */
export function matchLevel(diffs: PropositionDifference[], overlapRatio: number, coverage: number, shared: number): MatchLevel {
  if (diffs.some((d) => ESSENTIAL.has(d.kind))) return "incorrecta";
  if (shared < 3 || overlapRatio < 0.5) return "tematica";
  if (diffs.length || coverage < 0.5) return "parcial";
  return overlapRatio >= 0.75 && coverage >= 0.8 ? "exacta" : "sustancial";
}
