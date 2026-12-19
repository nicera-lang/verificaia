import { describe, expect, it } from "vitest";
import { explorerSearchUrl, verifierSearchLinks } from "../src/connectors/factcheck";

describe("Google Fact Check Explorer", () => {
  it("crea un enlace de búsqueda seguro y en español", () => {
    expect(explorerSearchUrl("El 5G causa covid")).toBe("https://toolbox.google.com/factcheck/explorer/search/El%205G%20causa%20covid;hl=es");
    expect(explorerSearchUrl("a/b;c?d#e")).toBe("https://toolbox.google.com/factcheck/explorer/search/a%20b%20c%20d%20e;hl=es");
    expect(explorerSearchUrl("   ")).toBe("https://toolbox.google.com/factcheck/explorer?hl=es");
  });
  it("aparece el primero en «Buscar en verificadores»", () => {
    const links = verifierSearchLinks("vacunas");
    expect(links[0]!.name).toBe("Google Fact Check Explorer");
    expect(links.map((l) => l.name)).toContain("Maldita.es");
  });
});
