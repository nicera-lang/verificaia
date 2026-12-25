import { describe, expect, it } from "vitest";
import { feedbackUrl } from "../src/worker/index";
// @ts-expect-error módulo JS del navegador sin tipos
import { temporalMismatch } from "../public/temporal.js";
// @ts-expect-error módulo JS del navegador sin tipos
import { decodeSummary, encodeSummary } from "../public/share-codec.js";

describe("3.0 · enlace al cuestionario de opinión", () => {
  it("solo se publica si es https y sin credenciales", () => {
    expect(feedbackUrl({ FEEDBACK_URL: "" })).toBeNull();
    expect(feedbackUrl({})).toBeNull();
    expect(feedbackUrl({ FEEDBACK_URL: "https://forms.gle/abc123" })).toBe("https://forms.gle/abc123");
    expect(feedbackUrl({ FEEDBACK_URL: "  https://tally.so/r/xyz  " })).toBe("https://tally.so/r/xyz");
    for (const bad of ["http://forms.gle/abc", "javascript:alert(1)", "data:text/html,hola", "https://u:p@forms.gle/x", "no es una url"]) {
      expect(feedbackUrl({ FEEDBACK_URL: bad }), bad).toBeNull();
    }
  });
});

describe("3.0 · posible desajuste temporal", () => {
  it("avisa si la fuente es más de un año anterior al contenido", () => {
    expect(temporalMismatch("2023-01-10", "2026-12-20")).toBeGreaterThan(365);
    expect(temporalMismatch("2026-06-01", "2026-12-20")).toBeNull();
    expect(temporalMismatch("2026-12-21", "2026-12-20")).toBeNull();
  });
  it("sin fechas válidas no dice nada", () => {
    expect(temporalMismatch(null, "2026-12-20")).toBeNull();
    expect(temporalMismatch("2023-01-10", null)).toBeNull();
    expect(temporalMismatch("ayer", "2026-12-20")).toBeNull();
  });
});

describe("3.0 · fragmentos compartidos manipulados (prueba de mutación)", () => {
  const enc = (o: unknown) => "j" + Buffer.from(JSON.stringify(o)).toString("base64url");
  it("descarta etiquetas, palabras y enlaces no permitidos", async () => {
    const evil = {
      v: 1, d: "<img src=x onerror=alert(1)>",
      c: [{ t: "<script>alert(1)</script>", l: "pwned", f: "x", w: "<b>Bulo</b>", s: [
        { n: "A", u: "javascript:alert(1)" }, { n: "B", u: "data:text/html,<script>" }, { n: "C", u: "https://ok.example/x" },
      ] }],
    };
    const out = await decodeSummary(enc(evil));
    expect(out.d).toBeNull();
    expect(out.c[0].l).toBe("insufficient");
    expect(out.c[0].f).toBe("");
    expect(out.c[0].w).toBeNull();
    expect(out.c[0].s.map((s: { u: string }) => s.u)).toEqual(["https://ok.example/x"]);
    // El texto se conserva como texto: la página lo pinta con textContent, nunca como HTML.
    expect(out.c[0].t).toBe("<script>alert(1)</script>");
  });
  it("no se rompe con entradas aleatorias", async () => {
    let seed = 20261222;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const alphabet = "abcXYZ019-_{}[]\":,<>/\\%zj";
    for (let i = 0; i < 300; i++) {
      const len = Math.floor(rnd() * 200);
      let code = rnd() < 0.5 ? "j" : "z";
      for (let k = 0; k < len; k++) code += alphabet[Math.floor(rnd() * alphabet.length)];
      const r = await decodeSummary(code);
      expect(r === null || Array.isArray(r.c)).toBe(true);
    }
    expect(await decodeSummary("j" + "A".repeat(13000))).toBeNull();
  });
  it("un resumen legítimo sigue funcionando de ida y vuelta", async () => {
    const s = { v: 1, d: "2026-12-22T10:00:00Z", c: [{ t: "Dato", l: "refuted", f: "", s: [{ n: "INE", u: "https://www.ine.es/" }], w: "Falso" }] };
    const out = await decodeSummary(await encodeSummary(s));
    expect(out.c[0]).toMatchObject({ t: "Dato", l: "refuted", w: "Falso" });
  });
});
