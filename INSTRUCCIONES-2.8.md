# VerificaIA 2.8.0 · Cómo publicarla

1. Descomprime el ZIP y sube los archivos a GitHub respetando las carpetas, como en versiones anteriores (39 archivos; hay 6 nuevos: `src/worker/limits.ts`, `src/worker/metrics.ts`, `tests/v28.test.ts`, `tests/corpus-metricas.test.ts`, `scripts/metricas-corpus.mjs` y la carpeta `eval/corpus/`).
2. Sube **también** `package.json` y `package-lock.json`: cambian la biblioteca de validación (zod 4).
3. Cloudflare despliega solo. En el registro de la compilación debe aparecer el Durable Object `DailyLimits` y el conjunto de métricas `verificaia_metricas`. No hay que crear nada a mano en el panel.
4. Comprueba que `https://verificaia.nicera.workers.dev/api/v1/health` muestra `"pipeline":"2.8.0"`.

## Si el despliegue falla
- Si el error menciona `durable_objects` o `migrations`, avísame con el texto del error.
- Vuelta atrás: en Cloudflare → Workers → verificaia → Deployments, elige la versión anterior y «Rollback».

## Una comprobación que tienes que hacer tú (no puedo abrir la web desde aquí)
**¿Tiene la web una marca «noindex»?** Abre la web en Chrome, pulsa F12 → pestaña *Network* → recarga → pulsa la primera fila (el documento) → *Response Headers*. Dime si aparece `X-Robots-Tag`. En el código de la página no hay ninguna marca así, así que si aparece la pone algún ajuste de Cloudflare.

## Ajustes
- `DAILY_LIMIT_PER_IP = "60"`: para que puedas hacer los lotes de 50. Después de la evaluación se puede volver a 30.
- `GLOBAL_DAILY_LIMIT = "0"`: sin tope global. Solo tiene sentido si pasas al plan de pago; entonces conviene poner, por ejemplo, `"300"`.

## Antes de empezar los lotes de 50
- La cuota gratuita de IA da para unos 50 análisis al día (estimación). Si un lote se queda sin IA a mitad, termínalo al día siguiente y apúntalo en `observaciones`.
- No cambiaré la herramienta mientras dure un lote.
