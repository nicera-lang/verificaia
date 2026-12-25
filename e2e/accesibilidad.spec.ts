/**
 * Accesibilidad ampliada (v2.13): lo que una revisión manual comprueba y se
 * puede automatizar. No sustituye a la prueba con lectores de pantalla reales.
 */
import { expect, test, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";

const PAGES = ["/", "/aprende.html", "/aprende-docentes.html", "/aprende-actividades.html", "/metodo.html", "/calidad.html", "/privacidad.html", "/aviso-legal.html", "/accesibilidad.html", "/estado.html"];

let ip = 0;
test.beforeEach(async ({ page }, info) => {
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `10.200.${info.parallelIndex}.${ip++ % 250}` });
});

async function analyzeExample(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Un bulo de salud" }).click();
  await page.getByLabel(/Entiendo que el texto se enviará/).check();
  await page.getByRole("button", { name: "Analizar", exact: true }).click();
  await expect(page.locator("#summary")).toContainText("Valoración del texto:", { timeout: 30_000 });
}

test("solo con teclado: saltar al contenido, escribir, aceptar y analizar", async ({ page }, info) => {
  test.skip(info.project.name !== "ordenador");
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Saltar al contenido" })).toBeFocused();
  await page.keyboard.press("Enter");
  // Desde el contenido principal se llega al cuadro de texto solo con el tabulador.
  for (let i = 0; i < 40 && !(await page.locator("#text").evaluate((n) => n === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(page.locator("#text")).toBeFocused();
  await page.keyboard.type("El paro juvenil en España fue del 15 % en 2024 según el INE.");
  for (let i = 0; i < 20 && !(await page.getByLabel(/Entiendo que el texto se enviará/).evaluate((n) => n === document.activeElement)); i++) await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(page.getByLabel(/Entiendo que el texto se enviará/)).toBeChecked();
  for (let i = 0; i < 10 && !(await page.getByRole("button", { name: "Analizar", exact: true }).evaluate((n) => n === document.activeElement)); i++) await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#summary")).toContainText("Valoración del texto:", { timeout: 30_000 });
  // El foco va a los resultados (no se queda en un botón oculto).
  const focusedInResults = await page.evaluate(() => !!document.activeElement?.closest("#results"));
  expect(focusedInResults).toBe(true);
});

test("sin desbordes a 320 px (reflujo, WCAG 1.4.10) en todas las páginas y en el resultado", async ({ page }, info) => {
  test.skip(info.project.name !== "ordenador");
  await page.setViewportSize({ width: 320, height: 640 });
  const over: string[] = [];
  for (const p of PAGES) {
    await page.goto(p);
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    if (w > 321) over.push(`${p}: ${w}px`);
  }
  await analyzeExample(page);
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  if (w > 321) over.push(`resultado: ${w}px`);
  expect(over).toEqual([]);
});

test("zoom al 200 % (1280 px → 640 px) sin desbordes y con el texto a la vista", async ({ page }, info) => {
  test.skip(info.project.name !== "ordenador");
  await page.setViewportSize({ width: 640, height: 400 });
  await analyzeExample(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(641);
  // La cabecera fija no debe ocupar más de un tercio de la pantalla.
  const h = await page.locator(".site-header").evaluate((n) => n.getBoundingClientRect().height);
  expect(h).toBeLessThan(400 / 3);
});

test("con «reducir movimiento» no hay animaciones ni transiciones largas", async ({ browser }, info) => {
  test.skip(info.project.name !== "ordenador");
  const ctx = await browser.newContext({ reducedMotion: "reduce", extraHTTPHeaders: { "cf-connecting-ip": "10.201.0.1" } });
  const page = await ctx.newPage();
  await analyzeExample(page);
  const long = await page.evaluate(() => [...document.querySelectorAll("*")].filter((n) => {
    const s = getComputedStyle(n);
    const secs = (v: string) => Math.max(...v.split(",").map((x) => parseFloat(x) * (x.trim().endsWith("ms") ? 0.001 : 1)));
    return secs(s.animationDuration) > 0.01 && s.animationName !== "none" || secs(s.transitionDuration) > 0.2;
  }).map((n) => n.className || n.tagName).slice(0, 5));
  expect(long).toEqual([]);
  await ctx.close();
});

test("tamaño mínimo de los controles: 24 × 24 px (WCAG 2.5.8)", async ({ page }, info) => {
  test.skip(info.project.name !== "movil");
  const small: string[] = [];
  const check = async (where: string) => {
    const found = await page.evaluate(() => [...document.querySelectorAll("button, input, select, textarea, summary, a.btn, [role=button]")]
      .filter((n) => {
        const r = n.getBoundingClientRect();
        const st = getComputedStyle(n);
        if (r.width === 0 || r.height === 0 || st.visibility === "hidden") return false;
        // Excepción de WCAG: casillas y botones de opción con su etiqueta pulsable al lado.
        if (n instanceof HTMLInputElement && ["checkbox", "radio"].includes(n.type) && n.closest("label")) return false;
        return r.width < 24 || r.height < 24;
      })
      .map((n) => `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ""} «${(n.textContent || (n as HTMLInputElement).value || n.getAttribute("aria-label") || "").trim().slice(0, 30)}» ${Math.round(n.getBoundingClientRect().width)}×${Math.round(n.getBoundingClientRect().height)}`));
    small.push(...found.map((f) => `${where}: ${f}`));
  };
  await page.goto("/");
  await check("portada");
  await analyzeExample(page);
  await check("resultado");
  expect(small).toEqual([]);
});

test("los títulos no se saltan niveles y cada página tiene un solo h1", async ({ page }, info) => {
  test.skip(info.project.name !== "ordenador");
  const problems: string[] = [];
  for (const p of PAGES) {
    await page.goto(p);
    const r = await page.evaluate(() => {
      const hs = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((h) => (h as HTMLElement).offsetParent !== null || h.closest("details"));
      const out: string[] = [];
      if (document.querySelectorAll("h1").length !== 1) out.push(`h1: ${document.querySelectorAll("h1").length}`);
      let prev = 1;
      for (const h of hs) {
        const lvl = Number(h.tagName[1]);
        if (lvl > prev + 1) out.push(`salto h${prev}→h${lvl} en «${h.textContent?.trim().slice(0, 40)}»`);
        prev = lvl;
      }
      return out;
    });
    problems.push(...r.map((x) => `${p}: ${x}`));
  }
  expect(problems).toEqual([]);
});

test("lo que anunciaría un lector de pantalla en el resultado (se guarda para revisarlo)", async ({ page }, info) => {
  test.skip(info.project.name !== "ordenador");
  await analyzeExample(page);
  const snap = await page.locator("#results").ariaSnapshot();
  writeFileSync("test-results/lector-pantalla-resultado.yml", snap);
  // Lo esencial está y tiene nombre: resultado, compartir, escuchar, nuevo análisis.
  expect(snap).toContain("Valoración del texto:");
  expect(snap).toMatch(/button "(🔊 )?Escuchar el resultado"/);
  expect(snap).toContain('button "Analizar otro texto"');
  // Ninguna imagen ni botón sin nombre.
  expect(snap).not.toMatch(/- (button|img|link)\s*$/m);
});

test("escuchar el resultado: lee la palabra, el porqué y la fuente; se puede parar", async ({ page }, info) => {
  test.skip(info.project.name !== "ordenador");
  await page.addInitScript(() => {
    const spoken: string[] = [];
    let speaking = false;
    // Voz simulada: el navegador de pruebas no tiene voces.
    const define = (k: string, v: unknown) => Object.defineProperty(window, k, { value: v, configurable: true, writable: true });
    define("__spoken", spoken);
    define("SpeechSynthesisUtterance", class { text: string; lang = ""; rate = 1; voice = null; onend: (() => void) | null = null; onerror = null; constructor(t: string) { this.text = t; } });
    define("speechSynthesis", { get speaking() { return speaking; }, getVoices: () => [], cancel: () => { speaking = false; }, speak: (u: { text: string }) => { speaking = true; spoken.push(u.text); } });
  });
  await analyzeExample(page);
  const btn = page.getByRole("button", { name: /Escuchar el resultado/ });
  await btn.click();
  await expect(page.getByRole("button", { name: /Parar la lectura/ })).toHaveAttribute("aria-pressed", "true");
  const text = await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken[0] ?? "");
  expect(text).toContain("Resultado de Ver-ía.");
  expect(text).toMatch(/Resultado: \S+/);
  expect(text).not.toContain("**");
  await page.getByRole("button", { name: /Parar la lectura/ }).click();
  await expect(page.getByRole("button", { name: /Escuchar el resultado/ })).toHaveAttribute("aria-pressed", "false");
});
