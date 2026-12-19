// @vitest-environment jsdom
/**
 * Comprobación automática de accesibilidad (axe-core) de las páginas
 * estáticas. No sustituye a la prueba manual con lector de pantalla.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import axe from "axe-core";

async function audit(file: string) {
  const html = readFileSync(resolve(process.cwd(), "public", file), "utf8");
  document.documentElement.innerHTML = html.replace(/<!doctype html>/i, "").replace(/<\/?html[^>]*>/gi, "");
  document.documentElement.lang = "es";
  const result = await axe.run(document, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    rules: { "color-contrast": { enabled: false } }, // jsdom no calcula estilos; se revisa con Lighthouse.
  });
  return result.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

describe("accesibilidad WCAG 2.2 AA (automática)", () => {
  it("index.html sin infracciones", async () => {
    expect(await audit("index.html")).toEqual([]);
  });
  for (const page of ["metodo.html", "privacidad.html", "aviso-legal.html", "accesibilidad.html", "404.html", "correcciones.html", "resultado.html", "informe.html", "aprende.html", "aprende-tecnicas.html", "aprende-actividades.html", "aprende-pensamiento.html", "aprende-docentes.html"]) {
    it(`${page} sin infracciones`, async () => {
      expect(await audit(page)).toEqual([]);
    });
  }
});
