// VER-ÍA – posible desajuste temporal (informe de auditoría, apartado H).
// Si la fuente es bastante anterior a la fecha del contenido, se avisa de que
// conviene comprobar que habla del mismo hecho. No cambia el resultado.

export const TEMPORAL_GAP_DAYS = 365;

/** Días que la fuente es anterior al contenido, si superan el umbral; si no, null. */
export function temporalMismatch(sourceDate, contentDate) {
  const iso = (d) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(`${d.slice(0, 10)}T12:00:00Z`) : null);
  const a = iso(sourceDate);
  const b = iso(contentDate);
  if (!a || !b || Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  const days = Math.round((b.getTime() - a.getTime()) / 86_400_000);
  return days > TEMPORAL_GAP_DAYS ? days : null;
}
