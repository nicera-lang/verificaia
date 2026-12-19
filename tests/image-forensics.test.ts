import { describe, expect, it } from "vitest";
// @ts-expect-error módulo JS del navegador sin tipos
import { analyzeImageBytes, parseTiff, sniffFormat } from "../public/image-forensics.js";

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** TIFF little-endian mínimo con IFD0 (texto), IFD Exif y, opcionalmente, GPS. */
function tiff(o: { make?: string; model?: string; software?: string; datetime?: string; original?: string; gps?: boolean; comment?: string }) {
  const out: number[] = [];
  const u16 = (v: number) => [v & 255, (v >> 8) & 255];
  const u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const ifd0: Array<[number, number, number[]]> = [];
  if (o.make) ifd0.push([0x010f, 2, ascii(o.make + "\0")]);
  if (o.model) ifd0.push([0x0110, 2, ascii(o.model + "\0")]);
  if (o.software) ifd0.push([0x0131, 2, ascii(o.software + "\0")]);
  if (o.datetime) ifd0.push([0x0132, 2, ascii(o.datetime + "\0")]);
  const exifEntries: Array<[number, number, number[]]> = [];
  if (o.original) exifEntries.push([0x9003, 2, ascii(o.original + "\0")]);
  if (o.comment) exifEntries.push([0x9286, 7, [...ascii("ASCII\0\0\0"), ...ascii(o.comment)]]);
  const hasExif = exifEntries.length > 0;
  const n0 = ifd0.length + (hasExif ? 1 : 0) + (o.gps ? 1 : 0);
  // Diseño: cabecera(8) · IFD0 · datos IFD0 · IFD Exif · datos Exif · IFD GPS
  const ifd0Off = 8;
  let dataOff = ifd0Off + 2 + n0 * 12 + 4;
  const ifd0Data: number[] = [];
  const entries0: number[] = [];
  for (const [tag, type, bytes] of ifd0) {
    entries0.push(...u16(tag), ...u16(type), ...u32(bytes.length));
    if (bytes.length <= 4) entries0.push(...bytes, ...Array(4 - bytes.length).fill(0));
    else { entries0.push(...u32(dataOff + ifd0Data.length)); ifd0Data.push(...bytes); }
  }
  const exifOff = dataOff + ifd0Data.length;
  const exifData: number[] = [];
  const exifIfd: number[] = [];
  let exifDataOff = exifOff + 2 + exifEntries.length * 12 + 4;
  for (const [tag, type, bytes] of exifEntries) {
    exifIfd.push(...u16(tag), ...u16(type), ...u32(bytes.length), ...u32(exifDataOff + exifData.length));
    exifData.push(...bytes);
  }
  const gpsOff = hasExif ? exifDataOff + exifData.length : exifOff;
  if (hasExif) entries0.push(...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifOff));
  if (o.gps) entries0.push(...u16(0x8825), ...u16(4), ...u32(1), ...u32(gpsOff));
  out.push(...ascii("II"), ...u16(42), ...u32(ifd0Off), ...u16(n0), ...entries0, ...u32(0), ...ifd0Data);
  if (hasExif) out.push(...u16(exifEntries.length), ...exifIfd, ...u32(0), ...exifData);
  if (o.gps) out.push(...u16(1), ...u16(0x0002), ...u16(5), ...u32(3), ...u32(0), ...u32(0));
  return out;
}
const seg = (marker: number, payload: number[]) => [0xff, marker, ((payload.length + 2) >> 8) & 255, (payload.length + 2) & 255, ...payload];
const jpeg = (...segs: number[][]) => new Uint8Array([0xff, 0xd8, ...segs.flat(), ...seg(0xc0, [8, 0, 100, 0, 200, 3]), 0xff, 0xd9]);
const xmp = (inner: string) => seg(0xe1, ascii(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><rdf:Description ${inner}/></x:xmpmeta>`));

function png(chunks: Array<[string, number[]]>) {
  const out = [0x89, ...ascii("PNG\r\n\x1a\n")];
  for (const [type, data] of [["IHDR", [0, 0, 1, 0, 0, 0, 0, 128, 8, 2, 0, 0, 0]] as [string, number[]], ...chunks, ["IEND", []] as [string, number[]]]) {
    const l = data.length;
    out.push((l >>> 24) & 255, (l >> 16) & 255, (l >> 8) & 255, l & 255, ...ascii(type), ...data, 0, 0, 0, 0);
  }
  return new Uint8Array(out);
}

const titles = (r: { findings: Array<{ title: string }> }) => r.findings.map((f) => f.title);

describe("procedencia de imágenes", () => {
  it("reconoce el formato", () => {
    expect(sniffFormat(jpeg())).toBe("jpeg");
    expect(sniffFormat(png([]))).toBe("png");
    expect(sniffFormat(new Uint8Array([1, 2, 3, 4]))).toBe("unknown");
  });

  it("lee cámara, fechas y GPS sin mostrar coordenadas", async () => {
    const t = parseTiff(new Uint8Array(tiff({ make: "Canon", model: "EOS R6", datetime: "2026:05:02 10:00:00", original: "2026:05:01 09:00:00", gps: true })));
    expect(t).toMatchObject({ make: "Canon", model: "EOS R6", datetimeOriginal: "2026:05:01 09:00:00", hasGps: true });
    const r = await analyzeImageBytes(jpeg(seg(0xe1, [...ascii("Exif\0\0"), ...tiff({ make: "Canon", model: "EOS R6", datetime: "2026:05:02 10:00:00", original: "2026:05:01 09:00:00", gps: true })])));
    expect(r.width).toBe(200);
    expect(titles(r)).toEqual(expect.arrayContaining(["Datos de la cámara o el móvil", "Contiene ubicación GPS", "La fecha de modificación no coincide con la de la foto"]));
    expect(JSON.stringify(r.findings)).not.toMatch(/\d+°/);
  });

  it("detecta edición con Photoshop y la declaración IPTC de IA en XMP", async () => {
    const r = await analyzeImageBytes(jpeg(
      seg(0xe1, [...ascii("Exif\0\0"), ...tiff({ software: "Adobe Photoshop 26.0 (Windows)" })]),
      xmp('Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"'),
    ));
    expect(titles(r)).toEqual(expect.arrayContaining(["Editada con un programa", "Los metadatos declaran contenido de IA"]));
  });

  it("detecta credenciales de contenido (C2PA) con IA declarada y el generador", async () => {
    const r = await analyzeImageBytes(jpeg(seg(0xeb, ascii("JP\0\0jumbc2pa  c2pa.actions digitalSourceType trainedAlgorithmicMedia claim_generator: OpenAI DALL-E"))));
    expect(r.c2pa.present).toBe(true);
    expect(titles(r)).toEqual(expect.arrayContaining(["Las credenciales de contenido (C2PA) declaran IA", "Rastro de un generador de imágenes con IA"]));
  });

  it("detecta los parámetros de Stable Diffusion en un PNG y en el comentario EXIF", async () => {
    const r = await analyzeImageBytes(png([["tEXt", ascii("parameters\0a cat on the moon\nNegative prompt: blurry\nSteps: 20, Sampler: Euler a")]]));
    expect(titles(r)).toContain("Rastro de un generador de imágenes con IA");
    const j = await analyzeImageBytes(jpeg(seg(0xe1, [...ascii("Exif\0\0"), ...tiff({ comment: "Steps: 30, Sampler: DPM++ 2M, CFG scale: 7" })])));
    expect(titles(j)).toContain("Rastro de un generador de imágenes con IA");
  });

  it("sin metadatos lo explica sin acusar", async () => {
    const r = await analyzeImageBytes(jpeg());
    expect(titles(r)).toEqual(["No tiene metadatos de origen"]);
    expect(r.findings[0].detail).toContain("No indica ni que sea falsa ni que sea auténtica");
  });

  it("no confunde palabras comunes con programas (canvas, profesora, imagen)", async () => {
    const r = await analyzeImageBytes(jpeg(seg(0xe1, [...ascii("Exif\0\0"), ...tiff({ software: "canvas imagen profesora", make: "Apple" })])));
    expect(titles(r)).not.toContain("Editada con un programa");
    expect(titles(r)).not.toContain("Rastro de un generador de imágenes con IA");
  });

  it("no se rompe con archivos corruptos", async () => {
    const bad = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, ...ascii("Exif\0\0MM\0*\xff\xff\xff\xff")]);
    await expect(analyzeImageBytes(bad)).resolves.toBeTruthy();
    const rnd = new Uint8Array(5000).map((_, i) => (i * 7919) % 256);
    await expect(analyzeImageBytes(rnd)).resolves.toBeTruthy();
  });
});
