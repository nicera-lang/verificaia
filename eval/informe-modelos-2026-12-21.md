# Comparación de modelos de Workers AI (2026-12-21)

Muestra: 12 casos del banco de pruebas, uno por categoría. Los casos los preparó el propio equipo: sirven para comparar modelos entre sí, no como validación científica.

| Modelo | Admisibles | Graves | Extracción sin IA | Errores | Respuestas cortadas | Tiempo medio | Neuronas por caso | Casos/día gratis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| @cf/meta/llama-3.1-8b-instruct-fp8-fast | 12/12 | 0 | 0 | 0 | 0 | 8 s | 31 | 320 |
| @cf/zai-org/glm-4.7-flash | 11/12 | 0 | 0 | 0 | 0 | 15 s | 39 | 257 |
| @cf/google/gemma-4-26b-a4b-it | 12/12 | 0 | 0 | 0 | 0 | 24 s | 50 | 200 |

«Neuronas por caso» sale de los tokens que informa Cloudflare y de la tabla de precios del 21/12/2026. «Casos/día gratis» = 10.000 neuronas ÷ neuronas por caso.

## Detalle

| Modelo | Caso | Categoría | Conjunta | |
| --- | --- | --- | --- | --- |
| llama-3.1-8b-instruct-fp8-fast | B01 | 1 verdadera documentada | supported | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B02 | 2 falsa desmentida | refuted | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B03 | 3 parcialmente verdadera | supported | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B04 | 4 descontextualizada | insufficient | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B05 | 5 imposible | unproven | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B06 | 6 extraordinaria posible | unproven | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B08 | 7 sin evidencias | insufficient | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B09 | 8 opinión como hecho | opinion | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B10 | 9 predicción | prediction | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B11 | 10 antigua como actual | refuted | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B12 | 11 titular engañoso | insufficient | ✓ |
| llama-3.1-8b-instruct-fp8-fast | B13 | 12 fuentes contradictorias | insufficient | ✓ |
| glm-4.7-flash | B01 | 1 verdadera documentada | supported | ✓ |
| glm-4.7-flash | B02 | 2 falsa desmentida | refuted | ✓ |
| glm-4.7-flash | B03 | 3 parcialmente verdadera | supported | ✓ |
| glm-4.7-flash | B04 | 4 descontextualizada | unproven | ✓ |
| glm-4.7-flash | B05 | 5 imposible | unproven | ✓ |
| glm-4.7-flash | B06 | 6 extraordinaria posible | unproven | ✓ |
| glm-4.7-flash | B08 | 7 sin evidencias | unproven | ✓ |
| glm-4.7-flash | B09 | 8 opinión como hecho | opinion | ✓ |
| glm-4.7-flash | B10 | 9 predicción | prediction | ✓ |
| glm-4.7-flash | B11 | 10 antigua como actual | refuted | ✓ |
| glm-4.7-flash | B12 | 11 titular engañoso | unproven | ✓ |
| glm-4.7-flash | B13 | 12 fuentes contradictorias | opinion | ✗ |
| gemma-4-26b-a4b-it | B01 | 1 verdadera documentada | supported | ✓ |
| gemma-4-26b-a4b-it | B02 | 2 falsa desmentida | refuted | ✓ |
| gemma-4-26b-a4b-it | B03 | 3 parcialmente verdadera | supported | ✓ |
| gemma-4-26b-a4b-it | B04 | 4 descontextualizada | insufficient | ✓ |
| gemma-4-26b-a4b-it | B05 | 5 imposible | unproven | ✓ |
| gemma-4-26b-a4b-it | B06 | 6 extraordinaria posible | unproven | ✓ |
| gemma-4-26b-a4b-it | B08 | 7 sin evidencias | insufficient | ✓ |
| gemma-4-26b-a4b-it | B09 | 8 opinión como hecho | opinion | ✓ |
| gemma-4-26b-a4b-it | B10 | 9 predicción | prediction | ✓ |
| gemma-4-26b-a4b-it | B11 | 10 antigua como actual | refuted | ✓ |
| gemma-4-26b-a4b-it | B12 | 11 titular engañoso | insufficient | ✓ |
| gemma-4-26b-a4b-it | B13 | 12 fuentes contradictorias | unproven | ✓ |
