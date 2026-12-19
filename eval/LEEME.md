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

En GitHub: **Actions → «Evaluación con casos reales» → Run workflow**. Usa estos secretos del repositorio (Settings → Secrets and variables → Actions):

- `CF_ACCOUNT_ID` y `CF_API_TOKEN`: para usar Workers AI, la misma IA que la web. El token se crea en Cloudflare → My Profile → API Tokens, con los permisos «Workers AI - Read» y «Workers AI - Edit» (o con el botón «Create a Workers AI API Token» de la página Workers AI → Use REST API).
- `FACTCHECK_API_KEY`: verificaciones previas de Google.
- `MISTRAL_API_KEY` (opcional): solo si no hay credenciales de Cloudflare y la cuenta de Mistral tiene saldo.

La evaluación gasta parte de la cuota gratuita diaria de Workers AI: lánzala cuando la web tenga poco uso o divídela en tandas. El informe (`informe.md`) queda como artefacto descargable de la ejecución.

En local: `EVAL_REAL=1 CF_ACCOUNT_ID=… CF_API_TOKEN=… FACTCHECK_API_KEY=… npm run eval:real`.

## Qué se mide

- **Acierto exacto** por etiqueta y global.
- **Errores graves**: un bulo (`refuted`) que sale como `supported`, o al revés. Objetivo para publicar: **0**.
- **Abstención**: casos que salen como `insufficient` o `unproven`. Es preferible a equivocarse, pero no debe pasar del 30 %.
- **Reconocimiento de verificaciones previas**: casos con verificación publicada que VerificaIA encuentra.
