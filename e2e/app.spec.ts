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

let ipCounter = 0;
test.beforeEach(async ({ page }, info) => {
  // En local, cada prueba simula una IP distinta para no chocar con el límite
  // de análisis por minuto (en Cloudflare esta cabecera la pone la red y no se puede falsear).
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `10.${info.parallelIndex}.${Math.floor(ipCounter++ / 250)}.${ipCounter % 250}` });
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

test("v2: titular claro, lectura fácil y resultados por partes", async ({ page }) => {
  await page.getByRole("button", { name: "Un dato del paro" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator(".headline")).not.toHaveText("", { timeout: 30_000 });
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await expect(page.locator(".easy-read").first()).toBeHidden();
  await page.getByLabel("Lectura fácil").check();
  await expect(page.locator(".easy-read").first()).toBeVisible();
  await page.getByText("Cómo leer este resultado").click();
  await expect(page.locator(".guide-list li")).toHaveCount(11);
  await expect(page.getByText(/generado automáticamente con inteligencia artificial/)).toBeVisible();
});

test("v2: compartir crea un enlace que abre un resumen sin servidor", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => { (navigator as unknown as { share?: unknown }).share = undefined; });
  await page.getByRole("button", { name: "Un bulo de salud" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await page.getByRole("button", { name: "Compartir resultado" }).click();
  await expect(page.locator("#share-status")).toContainText("Enlace copiado", { timeout: 10_000 });
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const url = copied.match(/https?:\/\/\S+/)![0];
  expect(url).toContain("/resultado.html#d=");
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Resultado compartido" })).toBeVisible();
  await expect(page.locator("#shared blockquote").first()).toContainText("vacunas");
  expect(await axeViolations(page)).toEqual([]);
});

test("v2: un enlace compartido manipulado no inyecta nada", async ({ page }) => {
  await page.goto("/resultado.html#d=jPHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg");
  await expect(page.getByText("El enlace no es válido")).toBeVisible();
});

test("v2: recibe texto compartido desde otra app", async ({ page }) => {
  await page.goto("/?text=" + encodeURIComponent("Dicen que el paro juvenil fue del 50 % en 2023 en España"));
  await expect(page.getByLabel("Texto a analizar")).toHaveValue(/paro juvenil/);
  expect(page.url()).not.toContain("text=");
  await page.goto("/?url=" + encodeURIComponent("https://example.com/noticia"));
  await expect(page.locator("#url")).toHaveValue("https://example.com/noticia");
});

test("v2: política de correcciones accesible", async ({ page }) => {
  await page.goto("/correcciones.html");
  await expect(page.getByRole("heading", { level: 1, name: "Política de correcciones" })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});
