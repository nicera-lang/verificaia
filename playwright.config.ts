import { defineConfig, devices } from "@playwright/test";

/**
 * Pruebas de extremo a extremo: levantan la web con Wrangler en modo
 * demostración (sin claves) y la usan como lo haría una persona, en
 * ordenador y en móvil.
 */
const PORT = 8788;
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "es-ES",
    // Permite inyectar axe-core para la auditoría de accesibilidad.
    bypassCSP: true,
  },
  projects: [
    { name: "ordenador", use: { ...devices["Desktop Chrome"] } },
    { name: "movil", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `node scripts/e2e-config.mjs && npx wrangler dev -c wrangler.e2e.toml --port ${PORT} --var MODE:demo --var FEEDBACK_URL:https://forms.gle/prueba-ver-ia --var DAILY_LIMIT_PER_IP:1000 --var GLOBAL_DAILY_LIMIT:0`,
    url: `http://localhost:${PORT}/api/v1/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
