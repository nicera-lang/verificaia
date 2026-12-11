# Cambios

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
