/**
 * Análisis de procedencia de imágenes en el navegador (la imagen no sale del
 * dispositivo). Lee los metadatos que suelen indicar origen o edición:
 *  - EXIF (cámara, programa, fechas, si hay ubicación GPS, miniatura interna),
 *  - XMP (programa, historial de edición, IPTC DigitalSourceType),
 *  - Content Credentials / C2PA (presencia y señales de IA declaradas),
 *  - textos de PNG que dejan algunos generadores de imágenes con IA.
 *
 * Son INDICIOS, no pruebas: los metadatos se pueden borrar o falsificar, y las
 * redes sociales suelen eliminarlos. No se hace reconocimiento facial ni se
 * analiza a las personas que aparecen.
 *
 * Las listas de programas son un SUPUESTO A REVISAR: se basan en marcas
 * conocidas que dejan algunos programas, y pueden cambiar.
 */

/** Programas de generación de imágenes con IA (coincidencia en metadatos). */
export const AI_GENERATORS = [
  ["midjourney", "Midjourney"], ["dall-e", "DALL·E (OpenAI)"], ["dall·e", "DALL·E (OpenAI)"], ["dalle", "DALL·E (OpenAI)"],
  ["openai", "OpenAI"], ["chatgpt", "ChatGPT (OpenAI)"], ["gpt-4o", "GPT-4o (OpenAI)"], ["gpt-image", "GPT Image (OpenAI)"], ["openai sora", "Sora (OpenAI)"],
  ["stable diffusion", "Stable Diffusion"], ["stablediffusion", "Stable Diffusion"], ["sdxl", "Stable Diffusion XL"], ["comfyui", "ComfyUI"],
  ["automatic1111", "AUTOMATIC1111"], ["invokeai", "InvokeAI"], ["novelai", "NovelAI"], ["firefly", "Adobe Firefly"],
  ["google imagen", "Google Imagen"], ["gemini", "Google Gemini"], ["synthid", "SynthID (Google)"], ["leonardo.ai", "Leonardo.Ai"], ["ideogram", "Ideogram"],
  ["flux.1", "FLUX"], ["black forest labs", "FLUX (Black Forest Labs)"], ["bing image creator", "Bing Image Creator"],
  ["microsoft designer", "Microsoft Designer"], ["grok", "Grok (xAI)"], ["runwayml", "Runway"], ["playground ai", "Playground AI"],
  ["nightcafe", "NightCafe"], ["dreamstudio", "DreamStudio"], ["craiyon", "Craiyon"],
];
/** Programas de edición (editar no es manipular, pero indica que la imagen no es la original de la cámara). */
export const EDITORS = [
  ["photoshop", "Adobe Photoshop"], ["lightroom", "Adobe Lightroom"], ["gimp", "GIMP"], ["affinity", "Affinity"], ["pixelmator", "Pixelmator"],
  ["snapseed", "Snapseed"], ["canva", "Canva"], ["picsart", "Picsart"], ["facetune", "Facetune"], ["paint.net", "Paint.NET"],
  ["photopea", "Photopea"], ["luminar", "Luminar"], ["capture one", "Capture One"], ["darktable", "darktable"], ["krita", "Krita"],
  ["inkscape", "Inkscape"], ["picmonkey", "PicMonkey"], ["fotor", "Fotor"], ["meitu", "Meitu"], ["vsco", "VSCO"],
];
/** Valores IPTC «Digital Source Type» que declaran contenido creado o modificado con IA. */
const AI_SOURCE_TYPES = {
  trainedalgorithmicmedia: "creada con IA generativa",
  compositewithtrainedalgorithmicmedia: "combina partes creadas con IA generativa",
  algorithmicmedia: "creada por un algoritmo",
  compositesynthetic: "combina elementos sintéticos",
};
/** Claves de texto de PNG que escriben algunos generadores (Stable Diffusion, ComfyUI…). */
const PNG_AI_KEYS = { parameters: "Stable Diffusion (AUTOMATIC1111 u otros)", prompt: "ComfyUI", workflow: "ComfyUI", "sd-metadata": "InvokeAI", dream: "Stable Diffusion", "ai_metadata": "generador de IA" };

const latin1 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return s; };
const utf8 = (u8) => { try { return new TextDecoder("utf-8", { fatal: false }).decode(u8); } catch { return latin1(u8); } };
const clean = (s) => String(s ?? "").replace(/\0+$/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300);

/* ---------- EXIF (TIFF) ---------- */
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

export function parseTiff(u8) {
  const out = { make: null, model: null, software: null, datetime: null, datetimeOriginal: null, artist: null, hasGps: false, userComment: null, thumbnail: null, imageDescription: null };
  if (u8.length < 8) return out;
  const le = u8[0] === 0x49 && u8[1] === 0x49;
  const be = u8[0] === 0x4d && u8[1] === 0x4d;
  if (!le && !be) return out;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const u16 = (o) => (o + 2 <= u8.length ? dv.getUint16(o, le) : 0);
  const u32 = (o) => (o + 4 <= u8.length ? dv.getUint32(o, le) : 0);
  const seen = new Set();

  const readIfd = (off, cb) => {
    if (!off || off + 2 > u8.length || seen.has(off) || seen.size > 8) return 0;
    seen.add(off);
    const n = Math.min(u16(off), 500);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (e + 12 > u8.length) break;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      const size = (TYPE_SIZE[type] ?? 1) * count;
      const valOff = size <= 4 ? e + 8 : u32(e + 8);
      cb(tag, type, count, valOff, size);
    }
    return u32(off + 2 + n * 12);
  };
  const str = (valOff, size) => (valOff + size <= u8.length ? clean(latin1(u8.subarray(valOff, valOff + Math.min(size, 2000)))) : null);

  let exifPtr = 0, gpsPtr = 0;
  const next = readIfd(u32(4), (tag, type, count, valOff, size) => {
    if (tag === 0x010f && type === 2) out.make = str(valOff, size);
    else if (tag === 0x0110 && type === 2) out.model = str(valOff, size);
    else if (tag === 0x0131 && type === 2) out.software = str(valOff, size);
    else if (tag === 0x0132 && type === 2) out.datetime = str(valOff, size);
    else if (tag === 0x013b && type === 2) out.artist = str(valOff, size);
    else if (tag === 0x010e && type === 2) out.imageDescription = str(valOff, size);
    else if (tag === 0x8769) exifPtr = u32(valOff);
    else if (tag === 0x8825) gpsPtr = u32(valOff);
  });
  if (exifPtr) {
    readIfd(exifPtr, (tag, type, count, valOff, size) => {
      if (tag === 0x9003 && type === 2) out.datetimeOriginal = str(valOff, size);
      else if (tag === 0x9286 && valOff + size <= u8.length && size > 8) {
        const head = latin1(u8.subarray(valOff, valOff + 8));
        const body = u8.subarray(valOff + 8, valOff + Math.min(size, 4000));
        let text;
        if (head.startsWith("UNICODE")) {
          text = new TextDecoder(le ? "utf-16le" : "utf-16be").decode(body.length % 2 ? body.subarray(0, body.length - 1) : body);
          // Algunos programas escriben UTF-16 en el orden contrario al del archivo.
          if (/[\u0100-\uffff]/.test(text.slice(0, 20)) && !/[\u00c0-\u024f]/.test(text.slice(0, 20))) {
            text = new TextDecoder(le ? "utf-16be" : "utf-16le").decode(body.length % 2 ? body.subarray(0, body.length - 1) : body);
          }
        } else text = latin1(body);
        out.userComment = clean(text) || null;
      }
    });
  }
  if (gpsPtr) {
    let coords = false;
    readIfd(gpsPtr, (tag) => { if (tag === 0x0002 || tag === 0x0004) coords = true; });
    out.hasGps = coords;
  }
  if (next) {
    let tOff = 0, tLen = 0;
    readIfd(next, (tag, type, count, valOff) => {
      if (tag === 0x0201) tOff = u32(valOff);
      else if (tag === 0x0202) tLen = u32(valOff);
    });
    if (tOff && tLen && tOff + tLen <= u8.length && tLen < 200_000 && u8[tOff] === 0xff && u8[tOff + 1] === 0xd8) {
      out.thumbnail = u8.slice(tOff, tOff + tLen);
    }
  }
  return out;
}

/* ---------- XMP ---------- */
export function parseXmp(xml) {
  const s = String(xml ?? "");
  const pick = (re) => { const m = s.match(re); return m ? clean(m[1]) : null; };
  const attrOrEl = (name) => pick(new RegExp(`${name}\\s*=\\s*"([^"]{1,300})"`, "i")) ?? pick(new RegExp(`<${name}>([^<]{1,300})</${name}>`, "i"));
  const dst = attrOrEl("Iptc4xmpExt:DigitalSourceType");
  const agents = [...s.matchAll(/stEvt:softwareAgent\s*=\s*"([^"]{1,200})"|<stEvt:softwareAgent>([^<]{1,200})</gi)].map((m) => clean(m[1] ?? m[2]));
  return {
    creatorTool: attrOrEl("xmp:CreatorTool"),
    digitalSourceType: dst,
    historyAgents: [...new Set(agents)].slice(0, 20),
    createDate: attrOrEl("xmp:CreateDate"),
    modifyDate: attrOrEl("xmp:ModifyDate"),
    credit: attrOrEl("photoshop:Credit"),
  };
}

/* ---------- contenedores ---------- */
function scanC2pa(u8) {
  const txt = latin1(u8);
  const ai = [];
  const low = txt.toLowerCase();
  for (const [k, v] of Object.entries(AI_SOURCE_TYPES)) if (low.includes(k)) ai.push(v);
  const gens = matchAll(low, AI_GENERATORS);
  return { present: true, aiDeclared: [...new Set(ai)], generators: [...new Set(gens)], hasActions: low.includes("c2pa.actions") };
}

function parseJpeg(u8, r) {
  let i = 2;
  const c2paParts = [];
  while (i + 4 <= u8.length && u8[i] === 0xff) {
    const marker = u8[i + 1];
    if (marker === 0xda || marker === 0xd9) break; // inicio de datos de imagen
    const len = (u8[i + 2] << 8) | u8[i + 3];
    if (len < 2) break;
    const seg = u8.subarray(i + 4, Math.min(i + 2 + len, u8.length));
    if (marker === 0xe1) {
      const head = latin1(seg.subarray(0, 40));
      if (head.startsWith("Exif\0")) r.exif = parseTiff(seg.subarray(6));
      else if (head.startsWith("http://ns.adobe.com/xap/1.0/")) r.xmpText = (r.xmpText ?? "") + utf8(seg.subarray(29));
    } else if (marker === 0xeb) {
      // APP11: JUMBF; Content Credentials (C2PA) usa la etiqueta «c2pa».
      if (latin1(seg).includes("c2pa")) c2paParts.push(seg);
    } else if (marker === 0xed) {
      r.hasIptc = true;
    }
    if (marker === 0xc0 || marker === 0xc2) {
      r.height = (seg[1] << 8) | seg[2];
      r.width = (seg[3] << 8) | seg[4];
      r.progressive = marker === 0xc2;
    }
    if (marker === 0xdb) r.quantTables = (r.quantTables ?? 0) + 1;
    i += 2 + len;
  }
  if (c2paParts.length) {
    const total = c2paParts.reduce((n, p) => n + p.length, 0);
    const all = new Uint8Array(Math.min(total, 2_000_000));
    let o = 0;
    for (const p of c2paParts) { if (o >= all.length) break; all.set(p.subarray(0, all.length - o), o); o += p.length; }
    r.c2pa = scanC2pa(all);
  }
}

async function inflateText(data) {
  if (typeof DecompressionStream === "undefined") return null;
  try {
    const ds = new DecompressionStream("deflate");
    const stream = new Blob([data]).stream().pipeThrough(ds);
    const buf = new Uint8Array(await new Response(stream).arrayBuffer());
    return utf8(buf.subarray(0, 20_000));
  } catch {
    return null;
  }
}

async function parsePng(u8, r) {
  let i = 8;
  r.pngText = [];
  while (i + 12 <= u8.length) {
    const len = ((u8[i] << 24) >>> 0) + (u8[i + 1] << 16) + (u8[i + 2] << 8) + u8[i + 3];
    const type = latin1(u8.subarray(i + 4, i + 8));
    const data = u8.subarray(i + 8, Math.min(i + 8 + len, u8.length));
    if (type === "IHDR") {
      r.width = ((data[0] << 24) >>> 0) + (data[1] << 16) + (data[2] << 8) + data[3];
      r.height = ((data[4] << 24) >>> 0) + (data[5] << 16) + (data[6] << 8) + data[7];
    } else if (type === "tEXt" || type === "iTXt" || type === "zTXt") {
      const z = data.indexOf(0);
      const key = latin1(data.subarray(0, z > 0 ? z : 0));
      let value = "";
      if (type === "tEXt") value = latin1(data.subarray(z + 1, z + 1 + 4000));
      else if (type === "zTXt") value = (await inflateText(data.subarray(z + 2))) ?? "";
      else {
        // iTXt: clave\0 compresión(1) método(1) idioma\0 clave traducida\0 texto
        const compressed = data[z + 1] === 1;
        let p = z + 3;
        p = data.indexOf(0, p) + 1; // idioma
        p = data.indexOf(0, p) + 1; // clave traducida
        const body = data.subarray(p);
        value = compressed ? ((await inflateText(body)) ?? "") : utf8(body.subarray(0, 20_000));
      }
      if (key === "XML:com.adobe.xmp") r.xmpText = (r.xmpText ?? "") + value;
      else r.pngText.push({ key: clean(key).slice(0, 80), value: clean(value) });
    } else if (type === "eXIf") {
      r.exif = parseTiff(data);
    } else if (type === "caBX") {
      r.c2pa = scanC2pa(data);
    } else if (type === "IEND") break;
    i += 12 + len;
  }
}

function parseWebp(u8, r) {
  let i = 12;
  while (i + 8 <= u8.length) {
    const type = latin1(u8.subarray(i, i + 4));
    const len = u8[i + 4] | (u8[i + 5] << 8) | (u8[i + 6] << 16) | ((u8[i + 7] << 24) >>> 0);
    const data = u8.subarray(i + 8, Math.min(i + 8 + len, u8.length));
    if (type === "EXIF") r.exif = parseTiff(latin1(data.subarray(0, 6)).startsWith("Exif\0") ? data.subarray(6) : data);
    else if (type === "XMP ") r.xmpText = utf8(data);
    else if (type === "C2PA") r.c2pa = scanC2pa(data);
    else if (type === "VP8X" && data.length >= 10) {
      r.width = 1 + (data[4] | (data[5] << 8) | (data[6] << 16));
      r.height = 1 + (data[7] | (data[8] << 8) | (data[9] << 16));
    }
    i += 8 + len + (len % 2);
  }
}

export function sniffFormat(u8) {
  if (u8[0] === 0xff && u8[1] === 0xd8) return "jpeg";
  if (latin1(u8.subarray(0, 8)) === "\x89PNG\r\n\x1a\n") return "png";
  if (latin1(u8.subarray(0, 4)) === "RIFF" && latin1(u8.subarray(8, 12)) === "WEBP") return "webp";
  return "unknown";
}

/** Coincidencia por palabra completa (evita falsos positivos como «canva» dentro de «canvas»). */
const reEscape = (k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = new Map();
export function matchAll(text, list) {
  const low = String(text ?? "").toLowerCase();
  return list.filter(([k]) => {
    if (!low.includes(k)) return false;
    if (!wordRe.has(k)) wordRe.set(k, new RegExp(`(^|[^a-z0-9])${reEscape(k)}([^a-z0-9]|$)`));
    return wordRe.get(k).test(low);
  }).map(([, v]) => v);
}

/** Lee los metadatos y devuelve indicios explicados en lenguaje claro. */
export async function analyzeImageBytes(u8) {
  const r = { format: sniffFormat(u8), exif: null, xmpText: null, c2pa: null, pngText: [], width: null, height: null };
  if (r.format === "jpeg") parseJpeg(u8, r);
  else if (r.format === "png") await parsePng(u8, r);
  else if (r.format === "webp") parseWebp(u8, r);
  const xmp = r.xmpText ? parseXmp(r.xmpText) : null;
  const findings = [];

  // 1. Declaraciones explícitas de IA
  const dst = (xmp?.digitalSourceType ?? "").split("/").pop()?.toLowerCase() ?? "";
  if (AI_SOURCE_TYPES[dst]) findings.push({ level: "ai", title: "Los metadatos declaran contenido de IA", detail: `El campo IPTC «Digital Source Type» indica que la imagen está ${AI_SOURCE_TYPES[dst]}.` });
  if (r.c2pa?.aiDeclared.length) findings.push({ level: "ai", title: "Las credenciales de contenido (C2PA) declaran IA", detail: `El manifiesto indica que la imagen está ${r.c2pa.aiDeclared.join(" y ")}.` });
  const aiText = [r.exif?.software, r.exif?.make, r.exif?.model, r.exif?.artist, r.exif?.userComment, r.exif?.imageDescription, xmp?.creatorTool, ...(xmp?.historyAgents ?? []), ...r.pngText.map((t) => `${t.key} ${t.value.slice(0, 500)}`)].join(" \n ");
  const gens = [...new Set([...matchAll(aiText, AI_GENERATORS), ...(r.c2pa?.generators ?? [])])];
  const pngAi = r.pngText.filter((t) => PNG_AI_KEYS[t.key.toLowerCase()]).map((t) => PNG_AI_KEYS[t.key.toLowerCase()]);
  const sdParams = /steps:\s*\d+.*sampler:|negative prompt:/i.test(`${r.exif?.userComment ?? ""} ${r.pngText.map((t) => t.value).join(" ")}`);
  if (gens.length || pngAi.length || sdParams) {
    findings.push({ level: "ai", title: "Rastro de un generador de imágenes con IA", detail: `Los metadatos mencionan: ${[...new Set([...gens, ...pngAi, ...(sdParams ? ["parámetros de generación (instrucciones, pasos, «sampler»)"] : [])])].join(", ")}.` });
  }

  // 2. Credenciales de contenido sin declaración de IA
  if (r.c2pa && !r.c2pa.aiDeclared.length) findings.push({ level: "info", title: "Tiene credenciales de contenido (C2PA)", detail: "La imagen incluye un registro de procedencia firmado. VerificaIA no comprueba la firma: ábrela en el verificador oficial de Content Credentials para ver quién la creó y qué cambios tuvo." });

  // 3. Edición
  const editors = [...new Set(matchAll([r.exif?.software, xmp?.creatorTool, ...(xmp?.historyAgents ?? [])].join(" "), EDITORS))];
  if (editors.length) findings.push({ level: "edit", title: "Editada con un programa", detail: `Los metadatos indican que pasó por: ${editors.join(", ")}. Editar (recortar, ajustar el color) no es lo mismo que manipular, pero significa que no es el archivo original de la cámara.` });
  if (r.exif?.datetimeOriginal && r.exif?.datetime && r.exif.datetimeOriginal !== r.exif.datetime) {
    findings.push({ level: "edit", title: "La fecha de modificación no coincide con la de la foto", detail: `Tomada: ${r.exif.datetimeOriginal}. Modificada: ${r.exif.datetime}. Puede deberse a una edición o a un simple guardado posterior.` });
  }

  // 4. Cámara y origen
  if (r.exif?.make || r.exif?.model) findings.push({ level: "info", title: "Datos de la cámara o el móvil", detail: `${[r.exif.make, r.exif.model].filter(Boolean).join(" ")}${r.exif.datetimeOriginal ? `, foto tomada el ${r.exif.datetimeOriginal}` : ""}. Estos datos se pueden falsificar, pero son coherentes con una foto real.` });
  if (r.exif?.hasGps) findings.push({ level: "privacy", title: "Contiene ubicación GPS", detail: "La imagen guarda dónde se tomó. VerificaIA no la muestra. Si es tuya, bórrala antes de compartir la foto para proteger tu privacidad." });

  // 5. Sin metadatos
  const hasAny = !!(r.exif && (r.exif.make || r.exif.model || r.exif.software || r.exif.datetimeOriginal)) || !!xmp || !!r.c2pa || r.pngText.length > 0;
  if (!hasAny) findings.push({ level: "info", title: "No tiene metadatos de origen", detail: "Es lo habitual en imágenes descargadas de redes sociales o mensajería (WhatsApp, X, Instagram…), que los borran. No indica ni que sea falsa ni que sea auténtica: búscala en otros sitios para encontrar su origen." });

  return {
    format: r.format,
    width: r.width, height: r.height,
    exif: r.exif ? { ...r.exif, thumbnail: undefined } : null,
    thumbnail: r.exif?.thumbnail ?? null,
    xmp,
    c2pa: r.c2pa,
    pngTextKeys: r.pngText.map((t) => t.key),
    findings,
  };
}
