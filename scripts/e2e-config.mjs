// Genera wrangler.e2e.toml: la misma configuración sin el binding de Workers AI,
// que en local exige una sesión remota con Cloudflare. Las pruebas de extremo
// a extremo corren en modo demostración y no usan IA real.
import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync("wrangler.toml", "utf8");
const out = src.replace(/^\[ai\]\s*\nbinding\s*=\s*"AI"\s*\n/m, "");
if (out === src) throw new Error("No se encontró el bloque [ai] en wrangler.toml");
writeFileSync("wrangler.e2e.toml", `# GENERADO por scripts/e2e-config.mjs; no editar.\n${out}`);
