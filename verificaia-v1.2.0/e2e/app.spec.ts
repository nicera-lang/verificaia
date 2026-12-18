import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

const AXE = readFileSync("node_modules/axe-core/axe.min.js", "utf8");

async function axeViolations(page: import("@playwright/test").Page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    // @ts-expect-error axe se inyecta en la página
    const r = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] });
    return r.violations.map((v: { id: string; nodes: unknown[] }) => `${v.id} (${v.nodes.length})`);
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase("verificaia"); q.onsuccess = q.onerror = q.onblocked = () => r(null); }));
  await page.reload();
});

test("portada: identidad, metadatos para compartir y sin desbordes", async ({ page }) => {
  await expect(page.getByRole("heading", { level: 1, name: "Comprueba una afirmación" })).toBeVisible();
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /og-image\.png$/);
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
  expect(await axeViolations(page)).toEqual([]);
});

test("ejemplo → análisis → resultado arriba → nuevo análisis", async ({ page }) => {
  await page.getByRole("button", { name: "Un bulo de salud" }).click();
  await expect(page.getByLabel("Texto a analizar")).toHaveValue(/vacunas/);
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Resultado" })).toBeVisible({ timeout: 30_000 });
  // El formulario se pliega y el resumen muestra contadores.
  await expect(page.locator("#form")).toBeHidden();
  await expect(page.locator(".summary-title")).toContainText(/afirmaci(ón|ones) analizada/);
  await expect(page.locator(".tally-item").first()).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole("button", { name: "Analizar otro texto" }).click();
  await expect(page.locator("#form")).toBeVisible();
  await expect(page.getByLabel("Texto a analizar")).toBeFocused();
});

test("historial: se guarda, se busca y se borra", async ({ page }) => {
  test.setTimeout(120_000);
  for (const ex of ["Un dato del paro", "Una opinión"]) {
    const again = page.getByRole("button", { name: "Analizar otro texto" });
    if (await again.isVisible()) await again.click();
    await page.getByRole("button", { name: ex }).click();
    await page.getByLabel(/Entiendo que el texto se enviará/).check();
    await page.getByRole("button", { name: "Analizar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Resultado" })).toBeVisible({ timeout: 30_000 });
  }
  await expect(page.locator(".history-card")).toHaveCount(2);
  await page.getByLabel("Buscar en tu historial").fill("horario colegios");
  await expect(page.locator(".history-card")).toHaveCount(1);
  await expect(page.locator("#history-count")).toContainText("1 de 2");
  await page.getByLabel("Buscar en tu historial").fill("");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Borrar todo el historial" }).click();
  await expect(page.locator("#history")).toContainText("Todavía no hay análisis guardados");
});

test("página 404 propia", async ({ page }) => {
  const res = await page.goto("/no-existe");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible();
});

test("bibliotecas de PDF y OCR servidas desde la propia web", async ({ request }) => {
  for (const path of ["/vendor/pdfjs/pdf.min.mjs", "/vendor/pdfjs/pdf.worker.min.mjs", "/vendor/tesseract/tesseract.esm.min.js",
    "/vendor/tesseract/worker.min.js", "/vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js", "/vendor/tessdata/spa.traineddata.gz"]) {
    const r = await request.get(path);
    expect(r.status(), path).toBe(200);
  }
  const csp = (await request.get("/")).headers()["content-security-policy"] ?? "";
  expect(csp).not.toContain("cdn.jsdelivr.net");
});
