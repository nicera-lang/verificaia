# VerificaIA 2.8.1 · Publicar y comparar modelos

## 1. Publicar (como siempre)
Sube los 8 archivos respetando las carpetas. Hay 3 nuevos: `tests/modelos.test.ts`, `tests/eval-modelos.test.ts` y `.github/workflows/comparar-modelos.yml`.
Esta versión **no cambia el modelo** que usa la web: solo la prepara para poder cambiarlo.

## 2. Comparar modelos (un día SIN lote de 50)
1. En GitHub, entra en el repositorio → pestaña **Actions**.
2. A la izquierda, pulsa **«Comparar modelos de IA»** → botón **Run workflow**.
3. Deja los campos como están (modelo actual, `glm-4.7-flash` y `gemma-4`, con 12 casos) y pulsa **Run workflow**.
4. Tarda unos 30–40 minutos. Al terminar, entra en la ejecución y descarga **informe-modelos** (abajo, en *Artifacts*).
5. Envíamelo y elegimos el modelo con los datos.

Gasta unas 8.000 de las 10.000 neuronas gratuitas del día (estimación), así que ese día la web tendrá poca IA disponible. Si la cuota se agota a mitad, el informe lo mostrará como errores: se repite otro día con menos modelos (por ejemplo, escribiendo solo `@cf/zai-org/glm-4.7-flash` en el campo «modelos»).

Usa los secretos `CF_ACCOUNT_ID` y `CF_API_TOKEN` que ya creaste para la evaluación con casos reales.
