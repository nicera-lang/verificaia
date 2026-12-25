/**
 * Nivel de evidencia según lo que se quiere probar (3.3).
 *
 * No todos los diseños de estudio sirven para todo: un ensayo clínico mide la
 * eficacia de una intervención, pero no la frecuencia de un problema en la
 * población; un caso aislado demuestra que algo puede ocurrir, no que sea
 * frecuente ni que lo cause. Este módulo clasifica qué afirma la frase
 * (eficacia, efecto adverso, frecuencia o existencia) y dice si el diseño del
 * estudio encontrado basta para ese propósito. Si no basta, el estudio es una
 * señal o contexto, nunca una prueba.
 */
import { HIGH_LEVEL_TYPES } from "../connectors/pubmed";

export type ClaimPurpose = "eficacia" | "efecto_adverso" | "frecuencia" | "existencia" | "general";

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const ADVERSE_RX = /\b(causa[n]?|provoca[n]?|produce[n]?|efectos? (secundari|advers)\w*|dana[n]?|perjudica\w*|aumenta[n]? el riesgo|toxic\w*|mata[n]?|envenena\w*|enferma[n]?)\b/;
const EFFICACY_RX = /\b(cura[n]?|previene[n]?|evita[n]?|reduce[n]? el riesgo|mejora[n]?|eficaz\w*|efectiv\w*|funciona[n]?|protege[n]?|trata[n]?|alivia[n]?|elimina[n]?|adelgaza\w*|refuerza[n]? el sistema)\b/;
const FREQUENCY_RX = /(\d+\s*%|\buno de cada\b|\bla mayoria\b|\bfrecuente\w*|\bhabitual\w*|\bcasos al ano\b|\bmillones de (casos|personas|afectados)\b|\bprevalencia\b|\bincidencia\b|\bcada vez mas\b)/;
const EXISTENCE_RX = /\b(existe[n]?|se ha[n]? (descubierto|detectado|documentado|registrado)|hay casos|se han dado casos|ha aparecido)\b/;

/** Qué intenta probar la afirmación. Si encaja en varias, gana la más exigente. */
export function claimPurpose(text: string): ClaimPurpose {
  const t = norm(text);
  if (FREQUENCY_RX.test(t)) return "frecuencia";
  if (ADVERSE_RX.test(t)) return "efecto_adverso";
  if (EFFICACY_RX.test(t)) return "eficacia";
  if (EXISTENCE_RX.test(t)) return "existencia";
  return "general";
}

/** Diseños de alto nivel adecuados para cada propósito. */
const FIT: Record<ClaimPurpose, string[]> = {
  eficacia: ["Meta-Analysis", "Systematic Review", "Randomized Controlled Trial", "Practice Guideline", "Guideline"],
  efecto_adverso: ["Meta-Analysis", "Systematic Review", "Randomized Controlled Trial", "Practice Guideline", "Guideline"],
  // Un ensayo mide un efecto en un grupo seleccionado, no cuántas personas lo tienen.
  frecuencia: ["Meta-Analysis", "Systematic Review", "Practice Guideline", "Guideline"],
  existencia: HIGH_LEVEL_TYPES,
  general: HIGH_LEVEL_TYPES,
};

export const PURPOSE_TEXT: Record<ClaimPurpose, string> = {
  eficacia: "la eficacia de algo",
  efecto_adverso: "un efecto adverso o un daño",
  frecuencia: "con qué frecuencia ocurre algo",
  existencia: "que algo existe u ocurre",
  general: "un dato general",
};

export interface DesignFit { fit: boolean; note: string | null }

/** ¿El diseño del estudio sirve para el propósito de la afirmación? */
export function designFits(purpose: ClaimPurpose, pubTypes: string[] | undefined): DesignFit {
  const types = pubTypes ?? [];
  if (types.some((t) => FIT[purpose].includes(t))) return { fit: true, note: null };
  if (types.some((t) => HIGH_LEVEL_TYPES.includes(t))) {
    return { fit: false, note: `El tipo de estudio no es el adecuado para probar ${PURPOSE_TEXT[purpose]}: cuenta como señal o contexto.` };
  }
  return {
    fit: false,
    note: purpose === "existencia" && types.includes("Case Reports")
      ? "Un caso documentado muestra que algo puede ocurrir, no con qué frecuencia ni que una cosa cause la otra."
      : `Estudio de bajo nivel para probar ${PURPOSE_TEXT[purpose]}: cuenta como señal o contexto.`,
  };
}

const PAST_EVENT_RX = /\b\p{L}{3,}(o|aron|ieron|ado|ido)\b|\b(ha|han) (sido|aparecido|ocurrido|muerto|visto)\b|\b(vio|vieron|fue|fueron|hubo|dijo|hizo|puso|tuvo|estuvo|murio|nacio|cayo|aparecio)\b/u;
const SPECIFIC_RX = /\b(19|20)\d{2}\b|\b\d{1,2} de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b|\b(ayer|hoy|esta semana|este mes|anoche)\b/;
const PLACE_HINT_RX = /\b(en (el|la|los|las) (rio|embalse|playa|calle|pueblo|barrio|ciudad|hospital|colegio|parque|costa)|en [A-ZÁÉÍÓÚ][a-záéíóúñ]+)/;

/**
 * 3.4: ¿se afirma un acontecimiento concreto (algo que pasó en un sitio y un momento)?
 * Un artículo científico o una enciclopedia explican fenómenos generales; no verifican
 * que un caso concreto haya ocurrido.
 */
export function isConcreteEvent(text: string, temporalScope: string | null): boolean {
  const t = norm(text);
  if (temporalScope) return true;
  return PAST_EVENT_RX.test(t) && (SPECIFIC_RX.test(t) || PLACE_HINT_RX.test(text));
}

export const CONCRETE_EVENT_NOTE = "Explica el fenómeno en general, pero no verifica este acontecimiento concreto (qué pasó, dónde y cuándo).";
