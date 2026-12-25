/**
 * Veredicto en lenguaje claro (v2.5): una palabra destacada, una frase y un
 * consejo, pensados para cualquier persona.
 *
 * Escala acordada:
 *   Bulo        → desmentido por verificadores o por el conocimiento científico.
 *   Falso       → contradicho por datos oficiales (una cifra incorrecta no es un bulo).
 *   Engañoso    → tiene parte de verdad, pero exagera, omite o está desfasado.
 *   Verdadero   → lo confirman fuentes fiables.
 *   No verificado → no hay pruebas suficientes en ningún sentido.
 *   En disputa  → fuentes fiables incompatibles.
 *   Opinión / Predicción / Humor → no se pueden declarar verdaderas o falsas.
 *
 * «No hay pruebas» nunca se traduce en «falso» ni en «desinformación»: la
 * ausencia de pruebas no demuestra la falsedad.
 */
import type { Label } from "./states";

export type VerdictKey =
  | "bulo" | "falso" | "enganoso" | "verdadero" | "no_verificado" | "en_disputa"
  | "opinion" | "prediccion" | "humor" | "no_verificable" | "parcialmente_cierto" | "mayoritariamente_cierto";

export interface PlainVerdict {
  key: VerdictKey;
  /** La palabra que se muestra en negrita. */
  word: string;
  /** Frase completa, con la palabra marcada entre ** ** para resaltarla. */
  sentence: string;
  /** Qué hacer con este contenido. */
  advice: string;
  /** Posición en la escala visual (0 = bulo … 3 = verdadero), o null si no procede. */
  scale: 0 | 1 | 2 | 3 | null;
  tone: "danger" | "warning" | "neutral" | "success" | "info";
  icon: "cross" | "warning" | "question" | "check" | "scale" | "comment" | "clock" | "smile";
  provisional: boolean;
  /**
   * En qué se apoya el veredicto: la fuente concreta, con enlace y fecha.
   * Los veredictos firmes («Bulo», «Falso», «Verdadero»…) solo se muestran
   * como firmes cuando hay una base enlazable; si no, quedan como provisionales.
   */
  basis?: VerdictBasis | null;
}

export interface VerdictBasis {
  /** Frase corta para mostrar: «Desmentido por Maldita.es». */
  text: string;
  source_name: string;
  url: string;
  /** Fecha de publicación de la fuente (AAAA-MM-DD), si se conoce. */
  date: string | null;
  kind: "factcheck" | "statistic" | "scientific" | "news" | "reference";
}

/** Claves de veredicto que afirman algo con firmeza y, por tanto, exigen una base enlazada. */
export const FIRM_KEYS: ReadonlySet<VerdictKey> = new Set(["bulo", "falso", "verdadero", "enganoso", "parcialmente_cierto", "mayoritariamente_cierto"] as VerdictKey[]);

const BASIS_VERB: Partial<Record<VerdictKey, string>> = {
  bulo: "Desmentido por", falso: "Desmentido por",
  enganoso: "Matizado por", parcialmente_cierto: "Matizado por", mayoritariamente_cierto: "Matizado por",
  verdadero: "Confirmado por",
};

/**
 * Añade la base al veredicto. Si es un veredicto firme y no hay ninguna fuente
 * enlazable que lo sostenga, pasa a provisional (nunca se afirma «Bulo» sin fuente).
 */
export function withBasis(v: PlainVerdict, src: { source_name: string; url: string; published_at: string | null; kind: VerdictBasis["kind"] } | null): PlainVerdict {
  if (!FIRM_KEYS.has(v.key)) return { ...v, basis: null };
  if (!src) return { ...v, basis: null, provisional: true };
  // 3.3: una obra de referencia nunca es una verificación primaria; se dice expresamente.
  const verb = src.kind === "reference" ? (v.key === "verdadero" ? "Recogido (sin verificación primaria) en" : "Contradicho (sin verificación primaria) por")
    : v.key === "falso" && src.kind === "scientific" ? "Contradice lo publicado en"
    : v.key === "falso" && src.kind === "statistic" ? "No coincide con"
    : BASIS_VERB[v.key] ?? "Según";
  return { ...v, basis: { text: `${verb} ${src.source_name}`, source_name: src.source_name, url: src.url, date: src.published_at ? src.published_at.slice(0, 10) : null, kind: src.kind } };
}

export interface VerdictInput {
  label: Label;
  provisional: boolean;
  /** Qué desmiente la afirmación cuando la etiqueta es «refuted». */
  refutedBy: "factcheck" | "science" | "statistic" | "reference" | "other";
  /** Matiz de la conclusión publicada por un verificador («mayormente cierto», «verdad a medias»). */
  nuance?: "mostly_true" | "half_true" | null;
  extraordinary: boolean;
  sensitive: boolean;
}

const NOT_VERIFIED_ADVICE = "No lo compartas hasta comprobarlo en una fuente fiable.";

export function plainVerdict(v: VerdictInput): PlainVerdict {
  const prov = v.provisional;
  switch (v.label) {
    case "refuted":
      if (v.refutedBy === "statistic" || v.refutedBy === "reference") {
        if (v.refutedBy === "reference") {
          return {
            key: "falso", word: "Falso",
            sentence: "Una obra de referencia o un artículo científico dice expresamente lo contrario: es **Falso**.",
            advice: "Consulta la fuente citada; si es un mito extendido, no lo compartas.",
            scale: 0, tone: "danger", icon: "cross", provisional: true,
          };
        }
        return {
          key: "falso", word: "Falso",
          sentence: "Los datos oficiales no coinciden con lo que dice: es **Falso**.",
          advice: "Consulta el dato correcto en la fuente oficial antes de compartirlo.",
          scale: 0, tone: "danger", icon: "cross", provisional: prov,
        };
      }
      return {
        key: "bulo", word: "Bulo",
        sentence: v.refutedBy === "science"
          ? "Choca con conocimientos científicos consolidados y no hay pruebas de que ocurriera: es un **Bulo**."
          : "Se ha desmentido: es un **Bulo**.",
        advice: "No lo compartas. Si te lo han enviado, puedes responder con el enlace del desmentido.",
        scale: 0, tone: "danger", icon: "cross", provisional: prov,
      };
    case "misleading":
      if (v.nuance === "mostly_true") {
        return {
          key: "mayoritariamente_cierto", word: "Mayoritariamente cierto",
          sentence: "Un verificador concluye que es cierto en lo esencial, con algún error o matiz: **Mayoritariamente cierto**.",
          advice: "Compártelo con el matiz que señala el verificador.",
          scale: 1, tone: "warning", icon: "warning", provisional: prov,
        };
      }
      if (v.nuance === "half_true") {
        return {
          key: "parcialmente_cierto", word: "Parcialmente cierto",
          sentence: "Un verificador concluye que una parte es cierta y otra no: **Parcialmente cierto**.",
          advice: "Separa lo que es cierto de lo que no antes de compartirlo.",
          scale: 1, tone: "warning", icon: "warning", provisional: prov,
        };
      }
      return {
        key: "enganoso", word: "Engañoso",
        sentence: "Tiene parte de verdad, pero exagera o le falta contexto: es **Engañoso**.",
        advice: "Lee el contexto completo antes de compartirlo y no te quedes solo con el titular.",
        scale: 1, tone: "warning", icon: "warning", provisional: prov,
      };
    case "outdated":
      return {
        key: "enganoso", word: "Engañoso",
        sentence: "Fue cierto en su momento, pero ya no lo es: hoy es **Engañoso**.",
        advice: "Comprueba la fecha del dato y busca la información más reciente.",
        scale: 1, tone: "warning", icon: "clock", provisional: prov,
      };
    case "supported":
      return {
        key: "verdadero", word: "Verdadero",
        sentence: prov
          ? "Las fuentes encontradas lo apoyan, aunque falta confirmarlo del todo: **Verdadero** (provisional)."
          : "Fuentes fiables lo confirman: es **Verdadero**.",
        advice: prov
          ? "Puede ser cierto, pero conviene confirmarlo en la fuente original."
          : "Puedes compartirlo citando la fuente que lo confirma.",
        scale: 3, tone: "success", icon: "check", provisional: prov,
      };
    case "disputed":
      return {
        key: "en_disputa", word: "En disputa",
        sentence: "Fuentes fiables dicen cosas distintas: está **En disputa**.",
        advice: "Compara las fuentes y no lo presentes como un hecho seguro.",
        scale: null, tone: "warning", icon: "scale", provisional: true,
      };
    case "opinion":
      return {
        key: "opinion", word: "Opinión",
        sentence: "Es una **Opinión**, no un dato: no se puede declarar verdadera o falsa.",
        advice: "Valora los argumentos y busca otras opiniones.",
        scale: null, tone: "info", icon: "comment", provisional: false,
      };
    case "prediction":
      return {
        key: "prediccion", word: "Predicción",
        sentence: "Habla del futuro: es una **Predicción** y todavía no se puede comprobar.",
        advice: "Para avisos oficiales (cierres, alertas), consulta directamente la fuente oficial.",
        scale: null, tone: "info", icon: "clock", provisional: false,
      };
    case "satire":
      return {
        key: "humor", word: "Humor",
        sentence: "Es **Humor** o sátira, no una noticia.",
        advice: "Si lo compartes, deja claro que es humor.",
        scale: null, tone: "info", icon: "smile", provisional: false,
      };
    case "unverifiable":
      return {
        key: "no_verificable", word: "No verificable",
        sentence: "Le faltan datos esenciales (quién, qué, dónde o cuándo) para saber qué comprobar: **No verificable** con la información disponible.",
        advice: "No lo compartas: busca antes la versión completa o la fuente original.",
        scale: 2, tone: "neutral", icon: "question", provisional: true,
      };
    default:
      // unproven, insufficient: se puede investigar, pero no hay pruebas suficientes
      return {
        key: "no_verificado", word: "No verificado",
        sentence: v.sensitive
          ? "No hay pruebas suficientes para afirmarlo: **No verificado**."
          : v.extraordinary
            ? "Es algo extraordinario y no hay pruebas suficientes: **No verificado**."
            : "No se han encontrado pruebas suficientes ni a favor ni en contra: **No verificado**.",
        advice: NOT_VERIFIED_ADVICE,
        scale: 2, tone: "neutral", icon: "question", provisional: true,
      };
  }
}

/** Orden de la escala visual, de izquierda a derecha. */
export const SCALE_STEPS = ["Bulo o falso", "Engañoso", "No verificado", "Verdadero"] as const;
