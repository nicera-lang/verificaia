# Evaluación con casos reales

Objetivo de la 2.0: **200 afirmaciones reales** ya verificadas, con el resultado esperado, para medir cuánto acierta VerificaIA antes de anunciarla como servicio público.

## Cómo ampliar el conjunto

Añade filas a `casos-reales.csv` (separador `;`, UTF-8):

| Columna | Qué poner |
| --- | --- |
| `id` | Identificador único (E007, B001…) |
| `afirmacion` | La frase tal como circula |
| `resultado_esperado` | Uno de: `supported`, `refuted`, `misleading`, `unproven`, `disputed`, `outdated`, `satire`, `opinion`, `prediction`, `unverifiable`, `insufficient` |
| `fuente` | Enlace a la verificación publicada (Newtral, Maldita.es, EFE Verifica…) o al dato oficial |
| `nota` | Opcional |

Reparto recomendado: 120 bulos desmentidos por verificadores reconocidos, 40 datos estadísticos (verdaderos y falsos), 20 de salud, 20 opiniones, predicciones o sátira. No incluyas datos personales de particulares.

## Cómo ejecutarla

En GitHub: **Actions → «Evaluación con casos reales» → Run workflow**. Usa los secretos del repositorio `MISTRAL_API_KEY` y `FACTCHECK_API_KEY` (Settings → Secrets and variables → Actions). El informe (`informe.md`) queda como artefacto descargable de la ejecución.

En local: `EVAL_REAL=1 MISTRAL_API_KEY=… FACTCHECK_API_KEY=… npm run eval:real`.

## Qué se mide

- **Acierto exacto** por etiqueta y global.
- **Errores graves**: un bulo (`refuted`) que sale como `supported`, o al revés. Objetivo para publicar: **0**.
- **Abstención**: casos que salen como `insufficient` o `unproven`. Es preferible a equivocarse, pero no debe pasar del 30 %.
- **Reconocimiento de verificaciones previas**: casos con verificación publicada que VerificaIA encuentra.
