# Evaluación de impacto en protección de datos (EIPD) de VER-ÍA

> Versión 1.2 · 22/12/2026 · Herramienta: VER-ÍA 3.0 (antes VerificaIA). La 1.1 añadió la consulta de prensa desde el navegador; la 1.2 añade el cuestionario de opinión opcional (formulario externo) y el límite diario común de la versión de prueba pública.
> Preparada como ayuda para el responsable. **No es asesoramiento jurídico.** Está pendiente una revisión externa por una persona con formación en protección de datos (ver el apartado 7).

- **Responsable:** Nicolás Cendrero Ramos, a título personal (proyecto independiente, sin participación ni financiación de ninguna institución).
- **Tratamiento:** análisis automatizado de textos que la persona usuaria introduce para comprobar afirmaciones, con inteligencia artificial y reglas fijas.
- **Personas afectadas:** quienes usan la herramienta (a partir de 14 años, o con una persona adulta) y, de forma accidental, terceras personas mencionadas en los textos.

## 1. ¿Es necesaria?

Se hace porque (a) se usa inteligencia artificial, que la AEPD considera tecnología innovadora a estos efectos, y (b) aunque se pide no hacerlo, las personas pueden pegar textos con datos de salud, ideología o datos de terceros. Es un tratamiento a pequeña escala, sin cuentas, sin perfiles y sin decisiones con efectos jurídicos sobre personas.

## 2. Descripción del tratamiento

| Dato | Origen | Dónde va | Conservación |
| --- | --- | --- | --- |
| Texto pegado o extraído (de un enlace, PDF o imagen) | Persona usuaria | Worker de Cloudflare (memoria) y Workers AI. Mistral (Francia) solo si el responsable lo configura como respaldo | No se guarda en el servidor. Cloudflare declara que no conserva las entradas ni las salidas de Workers AI tras responder y que no las usa para entrenar modelos |
| Afirmación normalizada y palabras clave | Derivadas del texto | Google Fact Check (Google LLC, EE. UU.), PubMed (NCBI, EE. UU.), Eurostat, INE, Wikipedia, OpenAlex, Europe PMC | Según cada servicio público; no se envía el texto completo |
| Palabras clave para buscar prensa | Derivadas del texto | GDELT (EE. UU.), consultado desde el navegador de la persona (desde la 2.12), que ve su IP como al visitar cualquier web; si falla, desde el servidor | Según GDELT; solo 2–4 palabras clave |
| Dirección IP | Conexión | Cloudflare: límites de ráfaga, Turnstile y contador diario | Ráfaga: 1 minuto. Contador diario: solo un hash SHA-256 de la IP con un valor aleatorio que cambia cada día, borrado al día siguiente. La IP no se escribe en registros ni métricas |
| Métricas de uso | Servidor | Workers Analytics Engine (Cloudflare) | Recuentos agregados sin textos, enlaces, afirmaciones ni IP: no son datos personales |
| Imágenes y PDF | Persona usuaria | Se procesan en el navegador; no se suben | No aplica |
| Historial y preferencias | Persona usuaria | Solo en su navegador (IndexedDB y almacenamiento local) | Hasta que la persona los borre |
| Respuestas al cuestionario de opinión (opcional) | Persona usuaria, solo si decide abrirlo | Formulario externo (Google Forms, de Google). VER-ÍA no recibe las respuestas ni sabe quién responde; el enlace no lleva el texto analizado ni ningún identificador | Las conserva el responsable mientras dure la fase de prueba y como máximo hasta el 30/06/2027; después se borran. El formulario no pide correo, nombre ni datos de contacto |
| Votos y reflexiones del modo aula | Docente | Solo en el navegador durante la sesión | No se envían ni se guardan; solo salen en el resumen que el docente descarga |

**Bases jurídicas:** prestación del servicio que la persona solicita (art. 6.1.b RGPD) para el análisis, e interés legítimo (art. 6.1.f RGPD) para la seguridad, los límites de uso y las métricas agregadas. La casilla del formulario es un aviso informativo, no la base jurídica.

**Transferencias internacionales:** a EE. UU. a través de Cloudflare, certificada en el Marco de Privacidad de Datos UE-EE. UU. (y con un acuerdo de tratamiento de datos que lo prevé), y de Google LLC. A PubMed y GDELT solo llegan palabras clave, no el texto ni datos de la persona usuaria.

## 3. Necesidad y proporcionalidad

- **Minimización:** solo se envía el texto que la persona ve en el cuadro; las imágenes y los PDF se leen en el dispositivo; a los servicios externos solo llegan palabras clave.
- **Sin cuentas** ni cookies de seguimiento o publicidad; sin analítica de terceros.
- **Enlaces compartidos:** el resumen va en el fragmento `#` de la dirección, que no llega al servidor.
- **Sin claves en el navegador:** desde la 2.8 no se puede introducir una clave propia de un servicio de IA, y se borran las que se guardaron antes.
- **Menores:** uso autónomo desde los 14 años (art. 7 LOPDGDD); por debajo, con familia o profesorado. En centros educativos decide el centro; el modo aula no trata datos del alumnado.

## 4. Riesgos y medidas

| Riesgo | Probabilidad | Impacto | Medidas | Riesgo residual |
| --- | --- | --- | --- | --- |
| Texto con datos de salud o de terceros enviado a la IA | Media | Medio | Aviso y casilla obligatoria; no se guarda; Workers AI sin conservación ni reentrenamiento (según Cloudflare) | Bajo |
| Transferencia a EE. UU. | Alta | Bajo-medio | Proveedores certificados en el Marco de Privacidad UE-EE. UU.; solo palabras clave a NCBI y GDELT | Bajo |
| Reidentificación por la IP del contador diario | Baja | Bajo | Hash con valor aleatorio diario que se borra al día siguiente; sin IP en registros ni métricas | Muy bajo |
| Acceso indebido a claves del servicio | Baja | Alto | Secretos solo en Cloudflare y GitHub; escaneo de secretos en la integración continua; Dependabot | Bajo |
| Resultado erróneo que perjudica a una persona | Media | Medio | No se evalúa a personas; abstención por defecto; los veredictos firmes exigen una fuente enlazada; aviso de IA; política de correcciones | Bajo-medio |
| Uso con menores en el aula | Media | Bajo | Edad mínima informada; modo aula sin datos del alumnado; recomendación de proyectar desde el equipo del docente | Bajo |
| Datos personales escritos en el cuestionario de opinión | Baja | Bajo | Formulario anónimo, sin recoger correo; aviso de no incluir datos personales ni el texto analizado; borrado al terminar la fase de prueba | Muy bajo |
| Abuso automatizado | Media | Bajo | Turnstile, límites por ráfaga y límite diario común | Bajo |

## 5. Transparencia sobre la inteligencia artificial

Reglamento (UE) 2024/1689, artículo 50 (aplicable desde el 2 de agosto de 2026):

- Aviso visible de que los resultados se generan con IA en cada pantalla de resultados.
- Marca legible por máquinas: cabecera `x-ai-generated: true` en las respuestas de la API, campo `generado_con_ia` en el JSON descargado y etiquetas `<meta name="ai-generated">` en los informes.
- Indicación «Resultado automático con IA» en las tarjetas y textos para compartir.

Conviene contrastar estas medidas con las directrices de la Comisión sobre el artículo 50 publicadas en 2026.

## 6. Conclusión

Con las medidas descritas, el riesgo residual se considera **bajo**. No se requiere consulta previa a la AEPD (art. 36 RGPD).

## 7. Revisión y firma

- [x] Condiciones de Workers AI comprobadas: sin conservación del contenido ni reentrenamiento, según la documentación de Cloudflare consultada el 21/12/2026.
- [x] Transferencias internacionales documentadas.
- [x] Política de privacidad y aviso legal actualizados con esta EIPD (21/12/2026; cuestionario añadido el 22/12/2026).
- [ ] Formulario creado sin recoger correos y con el aviso de no incluir datos personales (comprobar al crearlo).
- [ ] Revisión externa por una persona con formación en protección de datos.
- [ ] Firma del responsable: ______________________ · Fecha: ____ / ____ / ______
- Próxima revisión: cuando cambie un proveedor o el tipo de datos tratados, y como mínimo en diciembre de 2027.
