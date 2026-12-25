#!/usr/bin/env node
/**
 * Informe de uso de VER-ÍA a partir de las métricas sin contenido (Workers
 * Analytics Engine, conjunto «verificaia_metricas»). Uso:
 *   CF_ACCOUNT_ID=… CF_ANALYTICS_TOKEN=… node scripts/metricas-uso.mjs [días]
 * El token necesita el permiso de cuenta «Account Analytics: Read».
 * Escribe eval/informe-uso.md. Columnas del conjunto (ver src/worker/metrics.ts):
 *   blob1 ruta · blob2 código · blob3 error · blob4 modo · blob5 resultado
 *   double1 ms · double2 código · double3 nº de afirmaciones o fuentes · double4 titulares de verificadores (3.3)
 */
import { writeFileSync } from "node:fs";

const DATASET = "verificaia_metricas";
const EXTRACT = "/api/v1/claims/extract";
const ASSESS = "/api/v1/claims/assess";

export function queries(days) {
  const since = `timestamp > NOW() - INTERVAL '${days}' DAY`;
  const n = "SUM(_sample_interval)";
  return {
    porDia: `SELECT toStartOfInterval(timestamp, INTERVAL '1' DAY) AS dia, ${n} AS analisis FROM ${DATASET} WHERE ${since} AND blob1 = '${EXTRACT}' AND blob2 = '200' GROUP BY dia ORDER BY dia FORMAT JSON`,
    porRuta: `SELECT blob1 AS ruta, blob2 AS codigo, ${n} AS peticiones, SUM(_sample_interval * double1) / ${n} AS ms_medio FROM ${DATASET} WHERE ${since} GROUP BY ruta, codigo ORDER BY peticiones DESC FORMAT JSON`,
    veredictos: `SELECT blob5 AS resultado, ${n} AS afirmaciones FROM ${DATASET} WHERE ${since} AND blob1 = '${ASSESS}' AND blob2 = '200' GROUP BY resultado ORDER BY afirmaciones DESC FORMAT JSON`,
    titulares: `SELECT ${n} AS afirmaciones, SUM(_sample_interval * if(double4 > 0, 1, 0)) AS con_titulares, SUM(_sample_interval * double4) AS titulares FROM ${DATASET} WHERE ${since} AND blob1 = '${ASSESS}' AND blob2 = '200' FORMAT JSON`,
    errores: `SELECT blob1 AS ruta, blob3 AS error, ${n} AS veces FROM ${DATASET} WHERE ${since} AND blob3 != '' GROUP BY ruta, error ORDER BY veces DESC FORMAT JSON`,
  };
}

async function run(sql, account, token, fetchImpl) {
  const res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${account}/analytics_engine/sql`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: sql,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  const json = JSON.parse(text);
  return Array.isArray(json.data) ? json.data : [];
}

const fmt = (x, d = 0) => (x === undefined || x === null || Number.isNaN(Number(x)) ? "—" : Number(x).toLocaleString("es-ES", { maximumFractionDigits: d }));

/** Nombres legibles de los resultados que registra el Worker (p. ej., «bulo.sin_base»). */
export function outcomeLabel(raw) {
  if (!raw) return "(sin dato)";
  const [key, extra] = String(raw).split(".");
  const name = key.replace(/_/g, " ");
  return extra === "sin_base" ? `${name} (sin fuente enlazada)` : name;
}

export function report(r, days) {
  const L = [`# Uso de VER-ÍA · últimos ${days} días`, "", `Generado el ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC con las métricas sin contenido (sin textos ni direcciones IP).`, ""];
  const total = r.porDia.reduce((s, x) => s + Number(x.analisis || 0), 0);
  L.push(`**Análisis completados:** ${fmt(total)} (media de ${fmt(total / Math.max(1, days), 1)} al día).`, "");
  L.push("## Análisis por día", "", "| Día | Análisis |", "| --- | --- |", ...r.porDia.map((x) => `| ${String(x.dia).slice(0, 10)} | ${fmt(x.analisis)} |`), "");
  L.push("## Peticiones por ruta", "", "| Ruta | Código | Peticiones | Tiempo medio |", "| --- | --- | --- | --- |",
    ...r.porRuta.map((x) => `| ${x.ruta || "(otra)"} | ${x.codigo} | ${fmt(x.peticiones)} | ${fmt(Number(x.ms_medio) / 1000, 1)} s |`), "");
  L.push("## Resultados de las afirmaciones", "", "| Resultado | Afirmaciones |", "| --- | --- |", ...r.veredictos.map((x) => `| ${outcomeLabel(x.resultado)} | ${fmt(x.afirmaciones)} |`), "");
  const t = (r.titulares ?? [])[0];
  if (t) L.push("## Búsqueda directa en verificadores", "", `Afirmaciones con al menos un titular de verificador: ${fmt(t.con_titulares)} de ${fmt(t.afirmaciones)} (${fmt(t.titulares)} titulares en total).`, "");
  L.push("## Errores", "", r.errores.length ? "| Ruta | Error | Veces |\n| --- | --- | --- |\n" + r.errores.map((x) => `| ${x.ruta} | ${x.error} | ${fmt(x.veces)} |`).join("\n") : "Sin errores registrados.", "");
  L.push("Un error `quota` o `global_quota_exceeded` indica que se ha llegado al límite de IA o al tope diario. Los resultados «sin fuente enlazada» son veredictos firmes mostrados como provisionales.");
  return L.join("\n");
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const days = Math.max(1, Math.min(Number(process.argv[2] ?? 7) || 7, 90));
  const account = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_ANALYTICS_TOKEN || process.env.CF_API_TOKEN;
  if (!account || !token) {
    console.error("Faltan CF_ACCOUNT_ID y CF_ANALYTICS_TOKEN (permiso «Account Analytics: Read»).");
    process.exit(1);
  }
  const q = queries(days);
  const r = {};
  try {
    for (const [k, sql] of Object.entries(q)) r[k] = await run(sql, account, token, fetch);
  } catch (e) {
    console.error(`No se pudieron leer las métricas: ${e.message}`);
    console.error("Si el error es 401 o 403, el token no tiene el permiso «Account Analytics: Read».");
    process.exit(1);
  }
  const out = report(r, days);
  writeFileSync("eval/informe-uso.md", `${out}\n`);
  console.log(out);
}
