/**
 * «Aprende a detectar este bulo»: explicación educativa en lenguaje sencillo
 * para cada afirmación. Se genera con reglas fijas (sin IA) a partir del texto
 * y de los resultados de los dos motores. Nunca ridiculiza a quien lo creyó.
 */
import type { Claim } from "./schemas";
import type { CommonSenseView, JointView } from "./engines";

export interface LearnView {
  elements: string[];
  techniques: { name: string; why: string }[];
  knowledge: string[];
  steps: string[];
  note: string;
}

/** Coincidencia por palabras completas que funciona con acentos (\b no reconoce «á», «ú»…). */
const words = (alts: string) => new RegExp(`(?<![\\p{L}\\d])(?:${alts})(?![\\p{L}\\d])`, "iu");

const TECHNIQUES: { name: string; re: RegExp; why: string }[] = [
  { name: "Urgencia y llamada a compartir", re: words("urgente|última hora|compártelo|comparte|compartid|difunde|difundid|que lo sepa todo el mundo|antes de que lo borren|reenvía|reenvíalo"),
    why: "Meter prisa busca que compartas sin comprobar." },
  { name: "Lenguaje emocional", re: /(?<![\p{L}\d])(?:indignante|vergonzoso|escándalo|terrible|brutal|impactante|increíble|alarmante|aterrador|no te lo vas a creer)(?![\p{L}\d])|!{2,}/iu,
    why: "Las emociones fuertes reducen el tiempo que dedicamos a pensar." },
  { name: "Mayúsculas para llamar la atención", re: /(?<![\p{L}])\p{Lu}{4,}(?:[\s!¡?¿.,:]+\p{Lu}{2,})+(?![\p{L}])/u,
    why: "Escribir en mayúsculas imita un grito y busca alarmar." },
  { name: "Autoridad anónima o falso experto", re: words("un (?:médico|doctor|científico|experto|catedrático|investigador)|los (?:científicos|expertos|médicos) (?:dicen|afirman|confirman)|estudios (?:demuestran|confirman)|según fuentes"),
    why: "Se cita a «expertos» sin nombre ni publicación que se pueda comprobar." },
  { name: "Lo que «no quieren que sepas»", re: words("no quieren que (?:lo )?sepas|lo que (?:te )?ocultan|la verdad que esconden|los medios no (?:lo )?cuentan|silenciad[oa]"),
    why: "Presentar la información como secreta hace que parezca más valiosa y que cualquier desmentido parezca parte del encubrimiento." },
  { name: "Generalización absoluta", re: /(?<![\p{L}\d])(?:todos los|todas las|nadie|siempre|nunca|cien por cien)(?![\p{L}\d])|(?<![\d])100 ?%/iu,
    why: "Las afirmaciones absolutas casi nunca son exactas: la realidad suele tener matices." },
  { name: "Remedio o solución milagrosa", re: /(?<![\p{L}])(?:cura|elimina|acaba con|previene)(?![\p{L}]).*(?:en \d+ (?:horas|días)|definitivamente|para siempre|100 ?%)/iu,
    why: "Las promesas rápidas y totales en salud son una señal clásica de bulo." },
];

export function detectTechniques(text: string): { name: string; why: string }[] {
  return TECHNIQUES.filter((t) => t.re.test(text)).map(({ name, why }) => ({ name, why }));
}

export function buildLearn(claim: Claim, m1: CommonSenseView, joint: JointView, kinds: Set<string>): LearnView {
  const elements: string[] = [];
  const techniques = detectTechniques(claim.claim_text);
  if (m1.category === "extraordinary" || m1.category === "contradicts_established") elements.push("Cuenta algo muy sorprendente: lo extraordinario necesita pruebas extraordinarias.");
  if (m1.logic_issues.length) elements.push(...m1.logic_issues.map((i) => i.detail));
  if (!claim.temporal_scope) elements.push("No dice cuándo ocurrió: un hecho real de otra época puede presentarse como actual.");
  if (/\d/.test(claim.claim_text) && !/(?<![\p{L}])(según|fuente|ine|eurostat|ministerio|informe)(?![\p{L}])/iu.test(claim.claim_text)) elements.push("Da una cifra sin decir de dónde sale.");
  if (m1.satire_suspected) elements.push("Su forma recuerda al humor o la parodia.");

  const knowledge: string[] = [];
  if (m1.explanation) knowledge.push(m1.explanation);
  if (m1.principle && m1.principle !== m1.explanation) knowledge.push(m1.principle);
  if (m1.exceptions.length) knowledge.push(`Pero ojo: ${m1.exceptions.join(" ")}`);

  const steps: string[] = ["Para un momento: si te ha provocado una emoción fuerte, es buen momento para comprobar."];
  steps.push("Busca quién lo publicó primero y si lo cuentan medios o instituciones independientes.");
  if (claim.claim_type === "statistical") steps.push("Compara la cifra con la fuente oficial (INE, Eurostat o el organismo que la publica) y fíjate en el periodo y el territorio.");
  if (m1.category === "extraordinary" || m1.category === "contradicts_established") steps.push("Busca fotos o vídeos originales y haz una búsqueda inversa de imagen (Google Lens, TinEye) para ver si son de otro lugar o de otra fecha.");
  if (joint.alternatives.length) steps.push(`Descarta otras explicaciones: ${joint.alternatives.join(", ")}.`);
  if (kinds.has("scientific") || m1.domains.includes("medicina")) steps.push("En temas de ciencia o salud, consulta a sociedades científicas u organismos oficiales, no a una sola persona.");
  steps.push("Consulta si ya lo han verificado Maldita.es, Newtral, EFE Verifica o Google Fact Check Explorer.");

  return {
    elements: [...new Set(elements)].slice(0, 5),
    techniques,
    knowledge: knowledge.slice(0, 3),
    steps,
    note: "Cualquiera puede creerse o compartir una información falsa: lo importante es aprender a comprobarla.",
  };
}
