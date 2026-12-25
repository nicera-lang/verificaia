# VER-ÍA 3.3 · Informe de optimización de precisión y fiabilidad

Fecha: 23/12/2026. Base de comparación: versión 3.2.0 (copia sin modificar). Sin desplegar.

## 1. Diagnóstico (módulos revisados)

| Área | Módulo | Problema comprobado en 3.2 |
| --- | --- | --- |
| Correspondencia | `factcheck-match.ts`, `pipeline.ts` (withFactcheckRating) | Solo se comparaban palabras y una negación «sí/no». Una verificación del mismo tema con otro año, otra cifra u otro lugar decidía el resultado. La doble negación no se trataba. |
| Coherencia | `rules.ts`, `engines.ts`, `consistency.ts`, `verdict.ts` | Wikipedia aparecía como «Respalda directamente» (pertinencia «demuestra») y a la vez como «contexto». La base de un «Falso» podía ser cualquier fuente en contra, aunque no contara como prueba. |
| Clasificación | `reliability.ts` | Dos niveles: no estar en la lista interna hacía «dudosa» una fuente. La calidad del estudio (caso clínico) se mezclaba con la fiabilidad de la fuente. |
| Orígenes | `origins.ts` | Solo mismo dominio exacto o titulares casi idénticos. Una nota de agencia con titulares distintos contaba como dos medios (regla 14). |
| Estadística | `statistics.ts`, `pipeline.ts` | Se comparaba una cifra de una comunidad autónoma, de mujeres o de un mes con el dato nacional, total o anual. |
| Nivel de evidencia | `rules.ts`, `pubmed.ts` | Un diseño de alto nivel valía para cualquier afirmación (un ensayo para una frecuencia). |
| Motores y explicación | `engines.ts`, `pipeline.ts`, `app.js`, `report-core.js` | La explicación era una lista de argumentos sin separar lo comprobado, lo que lo sostiene y lo pendiente. |

## 2. Cambios

- `src/core/proposition.ts` (nuevo): compara polaridad (paridad de negaciones; concordancia negativa), cantidades y unidades (% frente a puntos), años, lugares, condiciones y modalidad. Las diferencias convierten la fuente en contexto (`mismatch`) y se explican.
- `factcheck-match.ts`: `factcheckDifferences`; `decideFactcheck` exige la misma proposición. En titulares de desmentido solo se comparan fecha y lugar.
- `reliability.ts`: niveles `fiable` / `no_evaluada` / `dudosa`; `weakDesign`, `usableAsProof`, `notProofReason`.
- `rules.ts`, `combine.ts`, `engines.ts`, `pipeline.ts`, `triangulation.ts`: usan `usableAsProof`; `mismatch` y `design_fit` impiden la prueba sólida; nueva pertinencia `respaldo_provisional`; regla 15 dice «no es una verificación primaria»; la base del veredicto nunca es una fuente de contexto.
- `verdict.ts`: base de obras de referencia «Recogido (sin verificación primaria) en…».
- `origins.ts`: dominio registrable, agencia firmante, nota de prensa, entradilla copiada (solo en prensa).
- `statistics.ts`: `comparabilityIssues` (territorio, población, definición, componente, frecuencia) → «no comparable».
- `src/core/evidence-purpose.ts` (nuevo): propósito (eficacia, efecto adverso, frecuencia, existencia) y diseño adecuado.
- `src/core/explain.ts` (nuevo): `explain3` (qué se comprobó, qué lo sostiene, qué falta) en el resultado, la interfaz y el informe.
- Interfaz: etiqueta «no evaluada», tres preguntas en «¿Por qué?», textos traducidos; corrección de reflujo en `/estado.html`.

No se han añadido motores, API, bases de datos, servicios de pago ni respuestas para noticias concretas; no se ha ampliado el catálogo estadístico ni la lista de verificadores.

## 3. Pruebas ejecutadas

| Tipo | Resultado |
| --- | --- |
| TypeScript (`tsc --noEmit`) | Sin errores |
| Vitest deterministas (IA y fuentes simuladas) | 348 superadas, 4 omitidas (las 4 requieren IA real: `EVAL_REAL=1`) |
| Regresión de los 15 JSON originales (`regresion-bateria.test.ts`) | 7 de 7 superadas |
| Nuevas 3.3 (`tests/v33.test.ts`) | 28 de 28 |
| Playwright (Chromium, ordenador y móvil, modo demostración) | 72 superadas, 8 omitidas |
| `wrangler deploy --dry-run` | Correcto (1037 KiB) |
| IA real o fuentes externas reales | **No ejecutadas** (sin acceso de red a Workers AI ni a las API desde este entorno) |

Pruebas modificadas por cambio de comportamiento deliberado (no para ajustarlas a un resultado): verificador desconocido → «no evaluada» (antes «dudosa»); caso clínico → fuente fiable que no es prueba; Wikipedia en la regla 15 → «respaldo provisional».

## 4. Comparación antes/después (escenarios deterministas)

| Escenario | 3.2 | 3.3 |
| --- | --- | --- |
| Verificación de otro año | Desmiente | Contexto |
| Verificación con otra cifra | Desmiente | Contexto |
| Verificación de otro lugar | Desmiente | Contexto |
| Doble negación / modalidad | Sin decisión | Sin decisión |
| Control: misma proposición | Desmiente | Desmiente |
| Verificador desconocido | Dudosa | No evaluada |
| Caso clínico aislado | Dudosa | Fiable, no prueba |
| Verificador sin https | Dudosa | Dudosa |
| Misma nota de agencia en dos medios | 2 orígenes | 1 origen |
| Regla de dos medios con esa nota | Verdadero (regla 14) | No demostrado |
| Paro de Andalucía frente a dato nacional | Verdadero | No verificado (no comparable) |
| Paro de las mujeres frente al total | Verdadero | No verificado (no comparable) |
| Deuda de un mes frente al dato anual | Verdadero | No verificado (no comparable) |
| Control: paro nacional anual | Verdadero | Verdadero |
| Control: deuda anual | Verdadero | Verdadero |

## 5. Errores y limitaciones que siguen

- **No hay medición con IA real.** El efecto sobre los lotes (aciertos, abstenciones, falsos «Bulo») solo se sabrá al pasarlos con la 3.3.
- **Más abstenciones posibles.** La comparación es conservadora: «puede», «solo», un año o un lugar distintos bastan para tratar una verificación como contexto. Es lo pedido, pero hay que vigilar si aparecen abstenciones injustificadas (p. ej., paráfrasis con sinónimos).
- **Comparación léxica.** No entiende sinónimos ni cifras escritas con letras («cien»); la lista de lugares es limitada; «Madrid» como sinónimo del Gobierno se trataría como territorio.
- **Sindicación.** De la prensa de GDELT solo se tiene el titular, así que la detección de agencia o entradilla actúa poco en esa fuente.
- **Propósito de la evidencia** por palabras clave: una frase ambigua puede clasificarse mal (se elige el propósito más exigente).
- **Reflujo de `/estado.html`:** la prueba fallaba de forma intermitente con la 3.3 y no con la 3.2; se ha corregido con CSS, pero no se ha identificado la causa exacta de la diferencia.
- Pendiente de antes: paro registrado (SEPE) no se añade porque el prompt prohíbe fuentes nuevas; refactorización aplazada; caso L1-007 sin causa conocida.
