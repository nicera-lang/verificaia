# Cambios

## 2.1.0 — 2026-12-18

### Cambiado
- **IA gratuita con Cloudflare Workers AI** (binding `[ai]`, modelo Llama 3.1 8B por defecto, configurable). Mistral dejó de ofrecer uso gratuito de la API (respondía 402); queda como respaldo si hay clave con saldo, y para quien use su propia clave.
- Si se agota la cuota diaria de IA, el análisis continúa sin IA y lo indica con un código (antes devolvía error 503).
- La evaluación con casos reales usa Workers AI por su API REST (`CF_ACCOUNT_ID`, `CF_API_TOKEN`).
- Privacidad y método actualizados: Cloudflare como proveedor de IA.
- Pruebas de extremo a extremo y `npm run dev:local` sin el binding de IA (en local exige sesión remota).

## 2.0.0 — 2026-12-18

### Producto y diseño
- Titular del resultado en una frase clara y guía «Cómo leer este resultado» con los 11 estados.
- Modo **Lectura fácil** (frases cortas por afirmación), recordado en el navegador.
- Resultados **por partes**: las tarjetas aparecen al extraer y se completan según termina cada comprobación (2 en paralelo); no se cierran los detalles abiertos ni se pierde el foco.
- **Compartir resultado**: enlace con un resumen codificado en la propia URL (no se guarda nada en el servidor) y tarjeta-imagen 1200×630; página `resultado.html` que valida el contenido antes de mostrarlo.
- **Compartir desde otras apps** (Web Share Target): con la web instalada en el móvil, «Compartir → VerificaIA» pega el texto o el enlace.
- Enlaces de **búsqueda inversa de imágenes** (Google Lens, TinEye, Bing).
- Aviso visible de uso de IA y **política de correcciones** con registro público.

### Verificación
- Nuevas series oficiales comprobadas en la API de Eurostat: precio de la vivienda (prc_hpi_a) y población extranjera (migr_pop1ctz).
- Conjunto de **casos reales** (`eval/casos-reales.csv`) y evaluación con la IA real (`npm run eval:real`, workflow manual) con métricas de acierto, errores graves y abstención.

### Fiabilidad, seguridad y rendimiento
- Caché en memoria de respuestas de fuentes públicas (6 h; verificaciones 1 h). Nunca guarda textos de las personas.
- Reintento con espera ante el límite por segundo de Mistral (429).
- Límite por IP también en `/claims/assess` (60/min) y límites más holgados para redes compartidas (análisis 15/min y 30/día).
- Diagnóstico de servicios protegido con `DIAG_TOKEN`; vigilancia diaria automática en GitHub Actions.
- Lectura del cuerpo de las peticiones con tope de 64 KB aunque no se declare el tamaño.

## 1.2.2 — 2026-12-18

### Corregido
- La IA real dejaba de usarse y aparecía «separador automático por frases». Ahora se entienden las respuestas de Mistral aunque lleguen como lista de fragmentos (razonamiento + texto), dentro de un bloque de código, con texto alrededor, como lista sin envoltorio o con nombres de campo en español. Límite de respuesta ampliado a 4.000 tokens.

### Añadido
- Autodiagnóstico de la IA: `/api/v1/health?check=llm` hace una prueba mínima con una frase fija (sin datos de nadie) e indica si la extracción y el juez funcionan y, si no, por qué.
- Si la IA falla, el aviso muestra un código (p. ej., `bad_output`) y el registro anota la etapa y los campos afectados, sin contenido.

## 1.2.1 — 2026-12-18

### Corregido
- «Error interno» al analizar en modo real: si la IA falla (clave rechazada, respuesta con formato inesperado), las afirmaciones se separan por frases y el análisis continúa con un aviso. Cuota agotada → mensaje «saturado, reintenta en un minuto».
- Las respuestas de Mistral se aceptan aunque traigan pequeñas desviaciones (números como texto, tipos en español, textos largos).
- Mensajes de error claros con código de referencia; el registro anota el tipo de fallo (sin contenido).

### Añadido
- Diagnóstico para la persona responsable: `/api/v1/health?check=services` comprueba si las claves de Mistral y Google funcionan (solo códigos de estado, sin gastar tokens).
- Turnstile: las dos claves se guardan como Secret en el panel (ya no en `wrangler.toml`), solo se exige si están las dos, modo «solo si hace falta interacción» y mensajes si el widget no carga.
- `REPORT_URL` apunta a las incidencias del repositorio; enlace al código en el aviso legal.

## 1.2.0 — 2026-12-17

### Diseño
- Identidad visual: logotipo, color propio (#0f5f73) con contraste AA en modo claro y oscuro.
- Selector de entrada como pestañas con icono (siguen siendo botones de opción accesibles).
- Botones «Prueba un ejemplo» (dato del paro, bulo de salud, opinión).
- Al analizar, el formulario se pliega y el resultado aparece arriba con contadores por tipo (icono + texto) y el botón «Analizar otro texto».
- Lenguaje claro: «Dos comprobaciones independientes llegan a la misma conclusión · seguridad media» con explicación desplegable (ⓘ).
- Acciones del resultado en cuadrícula en el móvil; historial en tarjetas con fecha, número de afirmaciones y resultados.
- Concordancia singular/plural en resúmenes e historial.

### Desarrollo web
- Vista previa al compartir (Open Graph y X), icono de pestaña, `manifest.webmanifest` e iconos: se puede instalar como app.
- pdf.js y Tesseract.js (y el idioma español) alojados en `public/vendor/`: ya no se usa jsDelivr; CSP más estricta.
- Límite de ráfagas por IP con el binding de Cloudflare `RATE_LIMITER` (6 por minuto, aproximado), además del límite diario y Turnstile.
- Registros de errores (Workers Logs) sin textos ni cabeceras: solo ruta, estado y duración.
- Caché: bibliotecas inmutables 1 año; HTML, CSS y JS siempre revalidados y con número de versión.
- SEO: `robots.txt`, `sitemap.xml`, enlace canónico, datos estructurados y página 404 propia.
- Pruebas de extremo a extremo con Playwright (ordenador y móvil, accesibilidad con axe) en GitHub Actions.
- `MODE = "live"` por defecto en `wrangler.toml`.

## 1.1.0 — 2026-12-11

### Añadido
- **Fuentes dudosas.** Cada fuente se clasifica como «fiable» o «dudosa» con reglas fijas (`src/core/reliability.ts`): verificador no reconocido, sin fecha o sin conclusión; artículo retractado o de poco peso (caso aislado, carta, editorial, preprint); dirección sin https. Una fuente dudosa se etiqueta, nunca cuenta como prueba sólida y no respalda el veredicto de la IA. Si el resultado no es firme, se muestra «fuente dudosa» en lugar de «provisional».
- **Búsqueda en el historial** por palabra, fuente, resultado o fecha (sin distinguir tildes), con contador accesible.

### Cambiado
- Historial limitado a los 100 análisis más recientes en cada navegador; los más antiguos se borran solos. Borrar todo pide confirmación.
- Política de reglas `rules-2026.12-v2`; pipeline 1.1.0.
- Texto «Provisional: las verificaciones no coinciden del todo» → «Las verificaciones no coinciden del todo».

## 1.0.0 — 11/12/2026

### Añadido
- **PDF en el navegador** (pdf.js 4.10.38): texto por página, metadatos (título, autoría, fechas)
  presentados como indicio, sin ejecutar contenido activo; límites de 20 MB y 100 páginas; OCR
  de las primeras 5 páginas si el PDF está escaneado. El archivo no sale del dispositivo.
- **Salud con PubMed**: búsqueda en inglés generada por la IA; solo metaanálisis, revisiones
  sistemáticas, ensayos controlados y guías cuentan como evidencia sólida; los artículos
  retractados se muestran y se excluyen.
- **Temas sensibles** (salud, elecciones, derecho): resultado siempre provisional y aviso con
  la fuente oficial que conviene consultar.
- **Cloudflare Turnstile** opcional contra bots y endpoint `GET /api/v1/config`.
- **Reporte de errores** con enlace configurable (`REPORT_URL`).
- **Páginas legales**: política de privacidad, aviso legal (LSSI y aviso de IA) y declaración de
  accesibilidad, como plantillas con los datos del titular por completar.
- **DESPLEGAR.md**: guía de publicación paso a paso.
- Versiones fijas de Tesseract.js (5.1.1) y pdf.js (4.10.38), comprobadas en el registro npm.


## 0.2.0 — 10/12/2026

### Corregido
- **Error de método: nivel frente a variación.** En la 0.1, «el paro bajó un 5 %» se comparaba
  con la tasa de paro (p. ej., 10,5 %) y podía salir como falsa. Ahora se distingue:
  nivel («bajó **al** 10 %»), variación («bajó **un** 2 %», «2 puntos»), tendencia («ha bajado»)
  y proporción («se duplicó»). Una variación en «%» sobre una tasa se calcula en puntos y en
  porcentaje relativo; si las dos lecturas no coinciden, se pide revisión humana.
- Las expresiones regulares no reconocían palabras con tilde («bajó», «subió», «millón») por el
  comportamiento ASCII de `\b` en JavaScript. Ahora se usan límites de palabra Unicode.
- Una palabra suelta («población») sin cifra ni tendencia ya no activa una serie estadística.

### Añadido
- **Tendencias y periodos de comparación:** «entre 2023 y 2025», «desde 2023», «respecto a 2023».
- **Seis series nuevas de Eurostat**, comprobadas en la API oficial: deuda pública y déficit
  (% del PIB; el déficit se muestra en positivo), abandono temprano de la educación,
  población de 25–34 años con estudios superiores y tasa de riesgo de pobreza.
- **Análisis de enlaces** (`POST /api/v1/articles/fetch`): validación anti-SSRF en cada
  redirección (máx. 3), bloqueo de IP literales y nombres internos, respeto de robots.txt,
  límites de 1 MB y 10 s, sin eludir muros de pago. Extrae texto, medio, autoría, fecha de
  publicación y de actualización y URL canónica; la fecha de publicación rellena la fecha de
  referencia del análisis.
- **Evolución del dato** en la interfaz: tabla accesible con los últimos periodos oficiales.
- Notas metodológicas por serie (p. ej., paro de la EPA frente a paro registrado).
- 47 pruebas nuevas (102 en total), incluidas 14 cargas de SSRF y 6 casos nuevos en el banco
  de evaluación.

## 0.1.0 — 10/12/2026
Primera versión funcional: texto y capturas, verificaciones previas, Eurostat e INE,
doble verificación reglas + IA, interfaz accesible e historial local.
