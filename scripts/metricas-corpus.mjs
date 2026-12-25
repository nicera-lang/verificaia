#!/usr/bin/env node
/**
 * Métricas del corpus de evaluación de VerificaIA.
 * Uso: node scripts/metricas-corpus.mjs eval/corpus/lote-1.csv [lote-2.csv …]
 * Lee CSV con separador «;» (ver eval/corpus/LEEME.md) y escribe
 * eval/corpus/informe-corpus.md. No usa red ni dependencias.
 */
import { readFileSync, writeFileSync } from "node:fs";

export const LABELS = ["bulo", "falso", "enganoso", "parcialmente_cierto", "mayoritariamente_cierto", "verdadero", "no_verificado", "no_verificable", "en_disputa", "opinion", "prediccion", "humor"];
const NEGATIVE = new Set(["bulo", "falso"]);
const ABSTAIN = new Set(["no_verificado", "no_verificable"]);
const FIRM = new Set(["bulo", "falso", "enganoso", "parcialmente_cierto", "mayoritariamente_cierto", "verdadero"]);

/** Formas plurales, femeninas y sinónimos que escriben las personas anotadoras. */
const ALIASES = {
  bulos: "bulo", falsa: "falso", falsos: "falso", falsas: "falso",
  verdadera: "verdadero", verdaderos: "verdadero", verdaderas: "verdadero", cierto: "verdadero", cierta: "verdadero",
  enganosa: "enganoso", enganosos: "enganoso", enganosas: "enganoso",
  parcialmente_cierta: "parcialmente_cierto", mayoritariamente_cierta: "mayoritariamente_cierto",
  no_verificados: "no_verificado", no_verificada: "no_verificado", no_verificadas: "no_verificado",
  no_verificables: "no_verificable", opiniones: "opinion", predicciones: "prediccion", prediccion_: "prediccion",
  humor_o_satira: "humor", satira: "humor", en_disputa_: "en_disputa",
};
/** Normaliza lo que escribe una persona («Bulo», «bulos», «No verificado», «VERDADERO») a la clave. */
export function norm(s) {
  const k = String(s ?? "").trim().toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\(.*?\)/g, "").trim().replace(/[.\s-]+/g, "_").replace(/^_+|_+$/g, "");
  return ALIASES[k] ?? k;
}

/** CSV con «;» y comillas dobles opcionales. */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ";") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  const [head, ...body] = rows;
  const h = head.map((x) => x.replace(/^\uFEFF/, "").trim());
  return body.map((r) => Object.fromEntries(h.map((k, i) => [k, (r[i] ?? "").trim()])));
}

/** Kappa de Cohen entre dos listas de etiquetas. */
export function cohenKappa(a, b) {
  const n = a.length;
  if (!n) return null;
  const cats = [...new Set([...a, ...b])];
  let agree = 0;
  for (let i = 0; i < n; i++) if (a[i] === b[i]) agree++;
  const po = agree / n;
  let pe = 0;
  for (const c of cats) pe += (a.filter((x) => x === c).length / n) * (b.filter((x) => x === c).length / n);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

const pct = (x, n) => (n ? `${((100 * x) / n).toFixed(1).replace(".", ",")} %` : "—");
const num = (x) => (x === null || Number.isNaN(x) ? "—" : x.toFixed(2).replace(".", ","));

export function metrics(rows) {
  const warnings = [];
  for (const r of rows) {
    for (const k of ["etiqueta_anotador_1", "etiqueta_anotador_2", "etiqueta_acordada", "veredicto_verificaia"]) {
      const v = norm(r[k]);
      if (v && !LABELS.includes(v)) warnings.push(`${r.id}: «${r[k]}» en ${k} no es una etiqueta válida`);
    }
  }
  const both = rows.filter((r) => norm(r.etiqueta_anotador_1) && norm(r.etiqueta_anotador_2));
  const kappa = cohenKappa(both.map((r) => norm(r.etiqueta_anotador_1)), both.map((r) => norm(r.etiqueta_anotador_2)));
  // Mismo cálculo contando «Bulo» y «Falso» como la misma etiqueta (los dos son el lado negativo de la escala).
  const merge = (k) => (NEGATIVE.has(k) ? "bulo_o_falso" : k);
  const kappaSide = cohenKappa(both.map((r) => merge(norm(r.etiqueta_anotador_1))), both.map((r) => merge(norm(r.etiqueta_anotador_2))));
  const done = rows.filter((r) => LABELS.includes(norm(r.etiqueta_acordada)) && LABELS.includes(norm(r.veredicto_verificaia)));
  const gold = (r) => norm(r.etiqueta_acordada);
  const got = (r) => norm(r.veredicto_verificaia);
  const exact = done.filter((r) => gold(r) === got(r)).length;
  // «Bulo» y «Falso» se cuentan como acierto entre sí (mismo lado de la escala).
  const sameSide = done.filter((r) => gold(r) === got(r) || (NEGATIVE.has(gold(r)) && NEGATIVE.has(got(r)))).length;
  const falseNeg = done.filter((r) => NEGATIVE.has(got(r)) && !NEGATIVE.has(gold(r)));
  const missed = done.filter((r) => NEGATIVE.has(gold(r)) && got(r) === "verdadero");
  const abstain = done.filter((r) => ABSTAIN.has(got(r))).length;
  const firm = done.filter((r) => FIRM.has(got(r)));
  const firmNoBasis = firm.filter((r) => norm(r.base_mostrada) === "no");
  const byType = new Map();
  for (const r of done) {
    const t = r.tipo || "(sin tipo)";
    const e = byType.get(t) ?? { n: 0, ok: 0 };
    e.n++;
    if (gold(r) === got(r) || (NEGATIVE.has(gold(r)) && NEGATIVE.has(got(r)))) e.ok++;
    byType.set(t, e);
  }
  const secs = done.map((r) => Number(String(r.segundos).replace(",", "."))).filter((x) => x > 0).sort((a, b) => a - b);
  const median = secs.length ? secs[Math.floor(secs.length / 2)] : null;
  return { total: rows.length, done: done.length, kappa, kappaSide, kappaN: both.length, exact, sameSide, falseNeg, missed, abstain, firm: firm.length, firmNoBasis, byType, median, warnings };
}

export function report(m, files) {
  const L = [];
  L.push("# Informe del corpus de evaluación", "");
  L.push(`Archivos: ${files.join(", ")}. Casos: ${m.total}; con veredicto y etiqueta acordada: ${m.done}.`, "");
  L.push("| Métrica | Resultado | Objetivo |", "| --- | --- | --- |");
  L.push(`| Acuerdo entre anotadores (kappa, ${m.kappaN} casos) | ${num(m.kappa)} | ≥ 0,70 |`);
  L.push(`| Acuerdo entre anotadores («Bulo» = «Falso») | ${num(m.kappaSide)} | ≥ 0,70 |`);
  L.push(`| Acierto exacto | ${pct(m.exact, m.done)} | — |`);
  L.push(`| Acierto («Bulo» y «Falso» como equivalentes) | ${pct(m.sameSide, m.done)} | — |`);
  L.push(`| **Falsos «Bulo/Falso»** | **${m.falseNeg.length} (${pct(m.falseNeg.length, m.done)})** | **< 2 %** |`);
  L.push(`| Bulos que salen como «Verdadero» | ${m.missed.length} | 0 |`);
  L.push(`| Abstención («No verificado» o «No verificable») | ${pct(m.abstain, m.done)} | ≤ 30 % |`);
  L.push(`| Veredictos firmes sin fuente enlazada | ${m.firmNoBasis.length} de ${m.firm} | 0 |`);
  L.push(`| Tiempo mediano | ${m.median ? `${m.median} s` : "—"} | — |`, "");
  L.push("## Acierto por tipo", "", "| Tipo | Casos | Acierto |", "| --- | --- | --- |");
  for (const [t, e] of [...m.byType.entries()].sort()) L.push(`| ${t} | ${e.n} | ${pct(e.ok, e.n)} |`);
  L.push("");
  if (m.falseNeg.length) {
    L.push("## Falsos «Bulo/Falso» (revisar primero)", "");
    for (const r of m.falseNeg) L.push(`- ${r.id}: VerificaIA «${r.veredicto_verificaia}», acordado «${r.etiqueta_acordada}». ${r.observaciones ?? ""}`.trim());
    L.push("");
  }
  if (m.missed.length) {
    L.push("## Bulos que salen como «Verdadero»", "");
    for (const r of m.missed) L.push(`- ${r.id}: ${r.observaciones ?? ""}`.trim());
    L.push("");
  }
  if (m.warnings.length) {
    L.push("## Avisos de formato", "");
    for (const w of m.warnings) L.push(`- ${w}`);
    L.push("");
  }
  L.push("Las cifras con pocos casos son orientativas: con 50 casos, un punto porcentual equivale a medio caso.");
  return L.join("\n");
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("Uso: node scripts/metricas-corpus.mjs eval/corpus/lote-1.csv [lote-2.csv …]");
    process.exit(1);
  }
  const rows = files.flatMap((f) => parseCsv(readFileSync(f, "utf8")));
  const out = report(metrics(rows), files);
  writeFileSync("eval/corpus/informe-corpus.md", `${out}\n`);
  console.log(out);
}
