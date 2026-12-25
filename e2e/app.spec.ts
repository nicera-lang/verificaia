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
  await expect(page.getByRole("heading", { name: "Resultado", exact: true })).toBeVisible({ timeout: 30_000 });
  // El formulario se pliega y el resumen muestra contadores.
  await expect(page.locator("#form")).toBeHidden();
  await expect(page.locator(".summary-title")).toContainText(/afirmaci(ón|ones) analizada/);
  await expect(page.locator(".verdict-summary .headline")).toBeVisible();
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
    await expect(page.getByRole("heading", { name: "Resultado", exact: true })).toBeVisible({ timeout: 30_000 });
    // Espera a que termine y se guarde antes de empezar el siguiente análisis.
    await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
    await expect(page.getByRole("link", { name: "Ver informe de verificación" })).toBeVisible();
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
  await expect(page.locator(".guide-list li")).toHaveCount(7);
  await expect(page.getByText(/generado automáticamente con inteligencia artificial/)).toBeVisible();
});

test("v2: compartir crea un enlace que abre un resumen sin servidor", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => { (navigator as unknown as { share?: unknown }).share = undefined; });
  await page.getByRole("button", { name: "Un bulo de salud" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await page.getByRole("button", { name: "Compartir…" }).click();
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

test("v2.4: tres paneles visibles (sentido común, verificación, conclusión) con el ejemplo de las alas", async ({ page }) => {
  await page.getByLabel("Texto a analizar").fill("A un vecino de Badajoz le salieron alas y voló sobre la ciudad durante una hora.");
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  const claim = page.locator("#claims .claim").first();
  await expect(claim.locator(".verdict-word")).toBeVisible();
  await claim.getByText("Ver el análisis completo").click();
  await expect(claim.getByRole("heading", { level: 4, name: /1 · Sentido común/ })).toBeVisible();
  await expect(claim.getByRole("heading", { level: 4, name: /2 · Verificación documental/ })).toBeVisible();
  await expect(claim.getByRole("heading", { level: 4, name: /3 · Conclusión conjunta/ })).toBeVisible();
  await expect(claim.locator(".panel-m1 .panel-result")).toContainText("Contradice conocimientos consolidados");
  await expect(claim.locator(".panel-m3 .indicators")).toContainText("Relación entre motores");
  await expect(claim.locator(".panel-m3 .indicators")).toContainText("Grado de confianza");
  await expect(claim.locator(".panel-m3 .indicators")).not.toContainText("%");
  // Sin respaldo académico consultable (sin red en las pruebas), no se declara falsa.
  await expect(claim.locator(".panel-m3 .panel-result")).toContainText(/Extraordinaria|Contradice/);
  await claim.locator(".panel-m1 summary").click();
  await expect(claim.locator(".panel-m1")).toContainText("prótesis o disfraz");
  await claim.getByText("Tabla de trazabilidad de evidencias").click();
  await claim.getByText("Aprende a detectar este bulo").click();
  await expect(claim.locator(".learn-box")).toContainText("Cómo comprobarla por tu cuenta");
  expect(await axeViolations(page)).toEqual([]);
});

test("v2.4: delfines en el Guadiana no se descartan por parecer raros; titular sensacionalista", async ({ page }) => {
  await page.getByLabel("Texto a analizar").fill("¡INCREÍBLE! DELFINES EN EL GUADIANA\nSe han descubierto delfines en el río Guadiana a la altura de Ayamonte, según varios pescadores.");
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await expect(page.locator(".headline-check")).toContainText("Titular");
  const dolphins = page.locator("#claims .claim", { hasText: "delfines en el río Guadiana" }).first();
  await expect(dolphins.locator(".verdict-word")).toContainText("No verificado");
  await expect(dolphins.locator(".verdict-word")).not.toContainText("Bulo");
  await dolphins.getByText("Ver el análisis completo").click();
  await expect(dolphins.locator(".panel-m1 .panel-result")).toContainText("Extraordinaria");
  expect(await axeViolations(page)).toEqual([]);
});

test("v2.3: informe de verificación con certeza, evidencias, contradicciones y limitaciones", async ({ page }) => {
  await page.getByRole("button", { name: "Un dato del paro" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  const link = page.getByRole("link", { name: "Ver informe de verificación" });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "Informe de verificación" })).toBeVisible();
  for (const h of ["1. Resumen", "2. Análisis de cada afirmación", "3. Transparencia y limitaciones generales", "4. Fuentes consultadas", "5. Método"]) {
    await expect(page.getByRole("heading", { level: 2, name: h })).toBeVisible();
  }
  await expect(page.getByRole("heading", { level: 4, name: /Nivel de certeza/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 4, name: "Contradicciones" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 4, name: /Motor 1 · Sentido común/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 4, name: /Motor 3 · Conclusión conjunta/ }).first()).toBeVisible();
  await expect(page.getByText("Uso de IA:")).toBeVisible();
  await expect(page.getByRole("button", { name: "Descargar informe (HTML)" })).toBeEnabled();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar informe (HTML)" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^informe-verificacion-\d{4}-\d{2}-\d{2}\.html$/);
  expect(await axeViolations(page)).toEqual([]);
});

test("v2.3: informe inexistente muestra un aviso", async ({ page }) => {
  await page.goto("/informe?id=00000000-0000-4000-8000-000000000000");
  await expect(page.locator(".notice-error")).toContainText("No se ha encontrado este análisis");
});

test("v2.3: procedencia de imagen (metadatos, IA declarada, edición y ELA) sin subirla", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET") requests.push(r.url()); });
  await page.getByText("Captura o imagen").click();
  await page.setInputFiles("#image", "e2e/fixtures/imagen-ia.jpg");
  const box = page.locator("#img-forensics");
  await expect(box).toBeVisible();
  await expect(box.locator(".headline")).toContainText("inteligencia artificial", { timeout: 15_000 });
  await expect(box).toContainText("Los metadatos declaran contenido de IA");
  await expect(box).toContainText("Editada con un programa");
  await expect(box).toContainText("Canon EOS R6");
  await box.getByText("Ver el análisis del nivel de error (ELA, experimental)").click();
  await expect(box.locator("canvas.ela-canvas")).toBeVisible({ timeout: 15_000 });
  expect(requests.filter((u) => !u.includes("/api/"))).toEqual([]);
  expect(requests.filter((u) => u.includes("/api/"))).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
});

test("v2.3: enlace a Google Fact Check Explorer en cada afirmación", async ({ page }) => {
  await page.getByRole("button", { name: "Un bulo de salud" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await expect(page.locator(".why-box").getByRole("link", { name: /Buscar en Google Fact Check Explorer/ }).first()).toHaveAttribute("href", /^https:\/\/toolbox\.google\.com\/factcheck\/explorer\/search\/.+;hl=es$/);
});

test("v2.3: sección Aprende accesible y actividad interactiva", async ({ page }) => {
  for (const p of ["/aprende", "/aprende-tecnicas", "/aprende-pensamiento", "/aprende-docentes"]) {
    await page.goto(p);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow, p).toBe(false);
    expect(await axeViolations(page), p).toEqual([]);
  }
  await page.goto("/aprende-actividades");
  const q1 = page.locator(".quiz-q").first();
  await q1.getByLabel("Falso experto").check();
  await q1.getByRole("button", { name: "Comprobar" }).click();
  await expect(q1.locator(".quiz-feedback")).toContainText("Correcto");
  const q2 = page.locator(".quiz-q").nth(1);
  await q2.getByLabel("Apelar a las emociones").check();
  await q2.getByRole("button", { name: "Comprobar" }).click();
  await expect(q2.locator(".quiz-feedback")).toContainText("Contexto falso");
  await expect(q2.locator(".quiz-expl")).toBeVisible();
  await page.locator("#pause-check input").first().check();
  await expect(page.locator(".pause-result")).toContainText("1 de 6");
  expect(await axeViolations(page)).toEqual([]);
});

test("v2.5: veredicto con palabra clara, escala visual y aviso de «No verificado»", async ({ page }) => {
  await page.getByRole("button", { name: "Un bulo de salud" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  const card = page.locator(".verdict-card").first();
  await expect(card.locator(".verdict-word")).toHaveText(/Bulo|Falso|Engañoso|No verificado|Verdadero/);
  await expect(card.locator(".verdict-sentence strong")).toHaveCount(1);
  await expect(page.locator(".verdict-summary .headline")).toContainText("Valoración del texto:");
  await expect(card.locator(".verdict-scale [aria-current='true']")).toHaveCount(1);
  expect(await axeViolations(page)).toEqual([]);
});

test("v2.5: barra de accesibilidad (tamaño de letra y alto contraste) que se recuerda", async ({ page }) => {
  const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  const before = await size();
  await page.getByRole("button", { name: /A\+/ }).click();
  expect(await size()).toBeGreaterThan(before);
  await page.getByRole("button", { name: /Contraste/ }).click();
  await expect(page.locator("html")).toHaveClass(/hc/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/hc/);
  expect(await size()).toBeGreaterThan(before);
  expect(await axeViolations(page)).toEqual([]);
});

test("v2.5: un texto en inglés se analiza y se avisa de la traducción", async ({ page }) => {
  await page.getByLabel("Texto a analizar").fill("Two sharks were filmed swimming in the streets of Kingston during Hurricane Melissa. The video was shared by thousands of people on social media.");
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await expect(page.locator("#summary")).toContainText("está en inglés");
  await expect(page.locator("#claims blockquote[lang='en']").first()).toBeVisible();
});

test("v2.7: compartir en WhatsApp, X, Telegram, Facebook e Instagram con el nombre de la herramienta y del autor", async ({ page }) => {
  await page.evaluate(() => { (navigator as unknown as { share?: unknown }).share = undefined; });
  await page.getByRole("button", { name: "Un bulo de salud" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  const wa = page.locator("#share-whatsapp");
  await expect(wa).not.toHaveAttribute("aria-disabled", "true");
  const href = decodeURIComponent((await wa.getAttribute("href"))!);
  expect(href).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(href).toContain("Nicolás Cendrero Ramos");
  expect(href).toContain("/resultado.html#d=");
  expect(await page.locator("#share-x").getAttribute("href")).toMatch(/^https:\/\/x\.com\/intent\/post\?text=/);
  expect(await page.locator("#share-telegram").getAttribute("href")).toMatch(/^https:\/\/t\.me\/share\/url/);
  expect(await page.locator("#share-facebook").getAttribute("href")).toMatch(/^https:\/\/www\.facebook\.com\/sharer/);
  await page.getByRole("button", { name: "Instagram (imagen)" }).click();
  await expect(page.locator("#share-status a[download='verificaia-instagram.png']")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".trust-line")).toContainText("Nicolás Cendrero Ramos");
  expect(await axeViolations(page)).toEqual([]);
});

test("v2.7: interfaz en otros idiomas (inglés) y veredicto traducido", async ({ page }) => {
  await page.getByLabel("Idioma").selectOption("en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check a claim");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByRole("button", { name: "A health hoax" }).click();
  await page.locator("#ack").check();
  await page.locator("#submit").click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await expect(page.locator(".verdict-word").first()).toHaveText(/Hoax|False|Misleading|Not verified|True|Not verifiable/);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check a claim");
  expect(await axeViolations(page)).toEqual([]);
});

test("v2.7: páginas de calidad y estado del servicio", async ({ page }) => {
  await page.goto("/calidad.html");
  for (const h of ["Accesibilidad", "Velocidad", "Fiabilidad y funcionamiento", "Seguridad", "Privacidad", "Cumplimiento"]) {
    await expect(page.getByRole("heading", { level: 2, name: h, exact: true })).toBeVisible();
  }
  expect(await axeViolations(page)).toEqual([]);
  await page.goto("/estado.html");
  await expect(page.locator("#status-box")).toContainText(/Modo demostración|Funciona con IA real/, { timeout: 10_000 });
  expect(await axeViolations(page)).toEqual([]);
  await page.goto("/aviso-legal.html");
  await expect(page.getByText(/No es un proyecto de la Universidad de Extremadura/)).toBeVisible();
});

test("v2.10: modo aula — predice, comprueba y reflexiona sin guardar datos", async ({ page }) => {
  await page.goto("/?aula=1");
  await expect(page.getByLabel(/Modo aula/)).toBeChecked();
  await page.getByRole("button", { name: "Un bulo de salud" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  // Paso 1: votación antes de ver nada.
  await expect(page.getByRole("heading", { name: "¿Qué creéis que es?" })).toBeVisible();
  await expect(page.locator("#results")).toBeHidden();
  await page.getByRole("button", { name: "Añadir un voto a «Es falso o un bulo»" }).click();
  await page.getByRole("button", { name: "Añadir un voto a «Es falso o un bulo»" }).click();
  await page.getByRole("button", { name: "Añadir un voto a «Es verdadero»" }).click();
  await expect(page.locator("#aula-n-falso")).toHaveText("2");
  expect(await axeViolations(page)).toEqual([]);
  // Paso 2 y 3.
  await page.getByRole("button", { name: "Paso 2 · Comprobar ahora" }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "¿Acertamos?" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#aula-reflect")).toContainText(/de 3 votos coinciden/);
  await page.getByLabel(/Qué pista os hizo dudar/).fill("No decía la fuente");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar el resumen de la clase" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^verificaia-aula-.*\.txt$/);
  expect(await axeViolations(page)).toEqual([]);
});

test("v2.10: opciones avanzadas plegadas y análisis cancelable", async ({ page }) => {
  await expect(page.getByLabel("País al que se refiere")).toBeHidden();
  await page.getByText("Más opciones: país y fecha del contenido").click();
  await expect(page.getByLabel("País al que se refiere")).toBeVisible();
  // Se retrasa la respuesta del servidor para poder cancelar.
  await page.route("**/api/v1/claims/extract", async (route) => { await new Promise((r) => setTimeout(r, 3_000)); await route.continue().catch(() => {}); });
  await page.getByRole("button", { name: "Un dato del paro" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await page.getByRole("button", { name: "Cancelar el análisis" }).click();
  await expect(page.locator("#form-error")).toContainText("Análisis cancelado");
  await expect(page.getByLabel("Texto a analizar")).toHaveValue(/paro/);
});

test("2.14: valoración global del texto, con ayuda y desglose", async ({ page }) => {
  await page.getByRole("button", { name: "Un bulo de salud" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  const g = page.locator(".verdict-summary.global");
  await expect(g.locator(".headline strong")).toHaveText(/Contiene desinformación|Contiene información engañosa|Sin desinformación detectada|Comprobado solo en parte|No se ha podido comprobar|No contiene datos comprobables/);
  await g.getByText("¿Qué significa esta valoración?").click();
  await expect(g.locator(".global-help")).toContainText("verificablemente falsa o engañosa");
  await expect(g.getByRole("link", { name: /Más sobre desinformación/ })).toHaveAttribute("href", "/aprende.html#desinformacion");
  expect(await axeViolations(page)).toEqual([]);
});

test("2.14: borrar este análisis vacía el formulario y el enlace, pero no el resto del historial", async ({ page }) => {
  test.setTimeout(120_000);
  for (const ex of ["Un dato del paro", "Una opinión"]) {
    const again = page.getByRole("button", { name: "Analizar otro texto" });
    if (await again.isVisible()) await again.click();
    await page.getByRole("button", { name: ex }).click();
    await page.getByLabel(/Entiendo que el texto se enviará/).check();
    await page.getByRole("button", { name: "Analizar", exact: true }).click();
    await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
    await expect(page.getByRole("link", { name: "Ver informe de verificación" })).toBeVisible();
  }
  await expect(page.locator(".history-card")).toHaveCount(2);
  await page.getByRole("button", { name: "Borrar este análisis" }).click();
  await expect(page.locator("#form")).toBeVisible();
  await expect(page.locator("#results")).toBeHidden();
  await expect(page.getByLabel("Texto a analizar")).toHaveValue("");
  await expect(page.getByLabel("Texto a analizar")).toBeFocused();
  await expect(page.locator("#url")).toHaveValue("");
  await expect(page.locator(".history-card")).toHaveCount(1);
  await expect(page.locator("#delete-status")).toContainText("Análisis borrado");
  expect(new URL(page.url()).search).toBe("");
  // Deshacer recupera el análisis y el texto.
  await page.locator("#delete-status").getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator("#results")).toBeVisible();
  await expect(page.locator(".history-card")).toHaveCount(2);
  await expect(page.getByLabel("Texto a analizar")).not.toHaveValue("");
});

test("3.0: aviso de prueba, cuestionario de opinión tras el resultado y ejemplos navideños", async ({ page }) => {
  const banner = page.locator("#beta-banner");
  await expect(banner).toContainText("Versión de prueba pública");
  await expect(banner.getByRole("link", { name: /Danos tu opinión/ })).toHaveAttribute("href", "https://forms.gle/prueba-ver-ia");
  await expect(page.locator("#feedback-box")).toBeHidden();
  await page.getByRole("button", { name: "Truco para la Lotería" }).click();
  await expect(page.getByLabel("Texto a analizar")).toHaveValue(/Lotería de Navidad/);
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  const box = page.locator("#feedback-box");
  await expect(box).toBeVisible();
  await expect(box.getByRole("link", { name: /Responder el cuestionario/ })).toHaveAttribute("target", "_blank");
  expect(await axeViolations(page)).toEqual([]);
});

test("3.0: si pegas solo un enlace en el cuadro de texto, pasa a «Enlace»", async ({ page }) => {
  const box = page.getByLabel("Texto a analizar");
  await box.focus();
  await page.evaluate(() => {
    const t = document.getElementById("text") as HTMLTextAreaElement;
    t.value = "https://www.ejemplo.es/noticia-de-prueba";
    t.dispatchEvent(new ClipboardEvent("paste", { bubbles: true }));
  });
  await expect(page.locator("#url")).toHaveValue("https://www.ejemplo.es/noticia-de-prueba");
  await expect(page.locator("#url-detected")).toBeVisible();
  await expect(page.locator('input[name="input-type"][value="url"]')).toBeChecked();
});

test("3.1: «Analizar otro texto» deja el formulario vacío y explica qué son las afirmaciones", async ({ page }) => {
  await page.getByRole("button", { name: "Un dato del paro" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  await page.getByRole("button", { name: "Analizar otro texto" }).click();
  await expect(page.getByLabel("Texto a analizar")).toHaveValue("");
  await expect(page.locator("#url")).toHaveValue("");
  await expect(page.locator('input[name="input-type"][value="text"]')).toBeChecked();
  await expect(page.locator(".history-card")).toHaveCount(1);
  await page.getByText("¿Cuántas cosas comprueba VER-ÍA?").click();
  await expect(page.locator(".how-claims")).toContainText("una sola afirmación");
  await expect(page.locator(".how-claims")).toContainText("El enlace de una verificación");
});

test("3.2: cada afirmación muestra el contraste entre tipos de fuente (triangulación)", async ({ page }) => {
  await page.getByRole("button", { name: "Un dato del paro" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  const tri = page.locator(".triangulation").first();
  await tri.getByText("Contraste entre fuentes (triangulación)").click();
  await expect(tri.locator("table.tri-table tbody tr")).toHaveCount(5);
  await expect(tri).toContainText("Datos oficiales (INE, Eurostat)");
  await expect(tri.locator(".tri-summary")).not.toBeEmpty();
  expect(await axeViolations(page)).toEqual([]);
});

test("3.3: el «¿Por qué?» responde a tres preguntas (qué se comprobó, qué lo sostiene y qué falta)", async ({ page }) => {
  await page.getByRole("button", { name: "Un dato del paro" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
  const x3 = page.locator("dl.explain3").first();
  await expect(x3.locator("dt")).toHaveText(["Qué se ha podido comprobar", "Qué lo sostiene", "Qué sigue sin demostrarse", "Por qué este resultado"]);
  for (const dd of await x3.locator("dd").all()) await expect(dd).not.toBeEmpty();
  expect(await axeViolations(page)).toEqual([]);
});
