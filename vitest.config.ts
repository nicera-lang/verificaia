import { defineConfig } from "vitest/config";

// Las pruebas unitarias están en tests/; las de extremo a extremo (Playwright) en e2e/.
export default defineConfig({
  test: { include: ["tests/**/*.test.ts"] },
});
