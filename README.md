# VER-ÍA (antes VerificaIA)

> Mira más allá del bulo.

Herramienta **gratuita, sin registro y de código abierto** que ayuda a comprobar afirmaciones:
separa un texto en afirmaciones, busca si ya fueron desmentidas por verificadores, compara las
cifras con estadísticas oficiales (Eurostat e INE) y da un resultado con **doble verificación**
(reglas + IA). Es una ayuda para personas, no un juez automático.

Versión vigente: **3.4.0** (23 de diciembre de 2026; política de reglas `rules-2026.12-v8`). La tabla siguiente es la de la versión 1.0; los cambios posteriores están en el CHANGELOG. **Para publicarla, sigue [DESPLEGAR.md](DESPLEGAR.md).** Ver [CHANGELOG.md](CHANGELOG.md).

## Qué incluía la versión 1.0

| Función | Estado |
| --- | --- |
| Texto pegado (hasta 20.000 caracteres, máx. 8 afirmaciones) | Listo |
| Captura o imagen: el texto se lee **en el navegador** (Tesseract.js); la imagen no sale del dispositivo | Listo |
| Extracción de afirmaciones con IA, validada contra el texto original | Listo |
| Verificaciones previas: API Google Fact Check + enlaces de búsqueda a Newtral, Maldita.es y EFE Verifica | Listo |
| Comparación numérica con Eurostat (paro, paro juvenil, inflación IPCA, población, PIB, deuda, déficit, abandono escolar temprano, estudios superiores 25–34, riesgo de pobreza) e INE (IPC mensual) | Listo |
| Distinción entre nivel, variación, tendencia y proporción («bajó al 10 %», «bajó un 2 %», «ha bajado desde 2023», «se duplicó») | Listo |
| Enlaces a noticias: lectura segura (anti-SSRF, robots.txt, sin eludir muros de pago) con medio, autoría y fechas | Listo |
| Evolución reciente del dato oficial junto al resultado | Listo |
| Doble verificación: juez de reglas + juez IA, con resultado provisional si discrepan | Listo |
| 11 estados en lenguaje claro, abstención explicada, «qué cambiaría la evaluación» | Listo |
| Historial solo en el dispositivo, exportar JSON, imprimir/guardar PDF, borrar | Listo |
| Modo demostración sin claves (IA simulada, datos estadísticos reales) | Listo |
| PDF leído en el navegador (texto, metadatos, OCR de páginas escaneadas) | Listo |
| Salud: artículos de PubMed (solo metaanálisis, revisiones, ensayos y guías cuentan; retractados excluidos) | Listo |
| Temas sensibles (salud, elecciones, derecho): resultado siempre provisional y aviso | Listo |
| Anti-bots con Cloudflare Turnstile (opcional) y canal de reporte de errores | Listo |
| Páginas de privacidad, aviso legal y declaración de accesibilidad (plantillas a completar) | Listo |
| OpenAlex, Crossref, más series del INE, consola de verificadores con cuentas | Futuras versiones |

## Probarlo en tu ordenador (5 minutos, sin cuentas)

Necesitas [Node.js 22](https://nodejs.org/).

```bash
npm install
npm run dev
```

Abre http://localhost:8787. Funcionará en **modo demostración**: la IA está simulada y la
web lo avisa con un cartel. Las estadísticas de Eurostat y del INE sí son reales.

Prueba, por ejemplo: «El paro juvenil en España fue del 40 % en 2024 según algunos medios.»

## Publicarlo gratis en Internet

### 1. Cuentas gratuitas necesarias

| Servicio | Para qué | Dónde |
| --- | --- | --- |
| Cloudflare | Alojar la web y la API (plan gratuito) | https://dash.cloudflare.com/sign-up |
| Mistral | IA (plan gratuito) | https://console.mistral.ai |
| Google Cloud | Clave de Google Fact Check Tools API (gratuita) | https://console.cloud.google.com |
| GitHub | Código público y despliegue automático | https://github.com |

**Importante (Mistral):** en el plan gratuito, Mistral puede usar los datos para entrenar sus
modelos salvo que lo desactives. Entra en la consola de administración de Mistral y desactiva
el uso de datos para entrenamiento antes de abrir la herramienta al público. Comprueba que la
opción está disponible en tu plan.

**Clave de Fact Check:** en Google Cloud, crea un proyecto, activa «Fact Check Tools API» y crea
una clave de API restringida a esa API.

### 2. Desplegar

```bash
npx wrangler login                      # abre el navegador para entrar en Cloudflare
npx wrangler secret put MISTRAL_API_KEY
npx wrangler secret put FACTCHECK_API_KEY
```

Cambia `MODE = "demo"` por `MODE = "live"` en `wrangler.toml` y publica:

```bash
npm run deploy
```

Wrangler te dará una dirección del tipo `https://verificaia.<tu-subdominio>.workers.dev`.

### 3. Despliegue automático desde GitHub (opcional)

Sube el proyecto a un repositorio **público** (las GitHub Actions son gratuitas en repositorios
públicos) y añade en *Settings → Secrets and variables → Actions*:
`CLOUDFLARE_API_TOKEN` (token con permiso «Edit Cloudflare Workers») y `CLOUDFLARE_ACCOUNT_ID`.
Cada cambio en `main` pasa las pruebas y se publica solo.

### 4. Protección frente a abusos (recomendado)

El límite diario por IP del código es aproximado (por instancia). Para un límite global, crea en
Cloudflare una regla de *Rate limiting* sobre `/api/v1/claims/extract`
(por ejemplo, 10 peticiones por IP cada 24 h). Comprueba qué reglas incluye tu plan.

## Cómo funciona por dentro

```
Navegador ── texto ──▶ POST /api/v1/claims/extract   (IA extrae; se descarta lo que no está en el texto)
          ◀─ afirmaciones
          ── por cada afirmación ──▶ POST /api/v1/claims/assess
                 1. Verificaciones previas (Google Fact Check)
                 2. Estadísticas oficiales (Eurostat / INE) → comparación con código (±0,5 p.p. o ±2 %)
                 3. Lector IA de verificaciones (cita literal obligatoria)
                 4. Juez A: tabla de reglas    Juez B: IA independiente
                 5. Combinación: firme si coinciden; provisional o «en disputa» si no
          ◀─ resultado + evidencias + límites
```

Cada afirmación es una petición corta para respetar los límites del plan gratuito de Cloudflare
(10 ms de CPU y 50 subpeticiones por invocación).

```
src/core/        lógica pura (sin Cloudflare): estados, reglas, doble juez, estadística, prompts
src/connectors/  Google Fact Check, Eurostat, INE, PubMed, lectura de noticias
src/worker/      API HTTP (errores RFC 9457, límites, cabeceras de seguridad)
public/          web accesible (HTML, CSS y JS sin dependencias)
tests/           pruebas unitarias, de API, de accesibilidad y banco de evaluación
```

### API

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/v1/health` | Estado y versiones |
| POST | `/api/v1/claims/extract` | `{text, country, reference_date?, personal_data_ack: true}` → afirmaciones |
| POST | `/api/v1/claims/assess` | `{claim, country, reference_date?}` → evaluación con evidencias |
| POST | `/api/v1/articles/fetch` | `{url}` → texto y metadatos de una noticia pública |
| GET | `/api/v1/config` | Configuración pública (modo, Turnstile, enlace de reportes) |

Cabecera opcional `X-Mistral-Key`: clave propia de la persona usuaria (no se guarda).

## Pruebas

```bash
npm run check    # tipos + todas las pruebas (unidades, API, SSRF, PubMed, accesibilidad, evaluación)
```

El banco de evaluación (`tests/eval.test.ts`) es **sintético** y sirve para detectar regresiones;
no mide la calidad real. Para eso hace falta un conjunto de afirmaciones etiquetadas por
verificadores profesionales (Fase 0: pedirlo a Newtral, Maldita.es o EFE Verifica).

La prueba automática de accesibilidad (axe-core) no sustituye a la revisión manual con lector
de pantalla (NVDA, VoiceOver, TalkBack) ni a Lighthouse para el contraste.

## Pendiente de comprobar antes de abrirlo al público

- [ ] Que la exclusión del entrenamiento está activa en la cuenta de Mistral.
- [ ] Que Newtral, Maldita.es y EFE Verifica aparecen en la API de Google Fact Check (búsquedas de prueba).
- [x] El OCR (Tesseract.js 5.1.1) y el lector de PDF (pdf.js 4.10.38) se sirven desde la propia web (`public/vendor/`, licencia Apache-2.0); probados en local sin peticiones externas.
- [ ] Rellenar los datos del titular en `public/privacidad.html`, `aviso-legal.html` y `accesibilidad.html`.
- [ ] Límites vigentes del plan gratuito de Mistral y cuota de la API de Fact Check.
- [ ] Prueba con lector de pantalla y prueba de comprensión con 5–8 personas.

## Licencia

AGPL-3.0. Si alguien ofrece una versión modificada como servicio, debe publicar sus cambios.
