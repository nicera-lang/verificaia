# VER-ÍA · Auditoría integral (rama `mejora/auditoria-integral`, versión 3.4.0)

Fecha: 23/12/2026. Base: 3.3.0 (rama `main` de la copia de trabajo). Sin publicar ni desplegar. La 3.3 ya incorporaba la primera parte de estas mejoras (misma proposición, fuentes en tres niveles, comparabilidad estadística, nivel de evidencia y explicación en tres preguntas); este informe recoge la auditoría completa y lo que añade la rama.

## A. Diagnóstico inicial

| # | Problema | Archivos | Gravedad | Consecuencia en VER-ÍA |
| --- | --- | --- | --- | --- |
| 1 | La correspondencia no distinguía protagonista, alcance, cifra exacta frente a límite, ausencia de evidencia frente a evidencia de ausencia ni avistamiento frente a confirmación; faltaban muchos países y ciudades | `proposition.ts`, `factcheck-match.ts` | Crítica | Una verificación sobre «costas australianas» desmentía una afirmación sobre España; «algunas» se trataba como «todas» |
| 2 | Sin clasificación explícita de la coincidencia (exacta, sustancial, parcial, temática, incorrecta) | `factcheck-match.ts`, `rules.ts`, `engines.ts` | Crítica | Una coincidencia parcial podía llegar a prueba sólida si la IA lectora la daba por «la misma» |
| 3 | Un artículo científico o una enciclopedia podían respaldar un acontecimiento concreto | `pipeline.ts`, `rules.ts` | Crítica | Riesgo de confirmar un suceso porque el fenómeno es posible |
| 4 | Titulares de prensa sobre otro lugar, fecha o protagonista contaban para la regla de dos medios (regla 14) | `pipeline.ts`, `rules.ts` | Alta | «Verdadero» provisional con noticias de otro hecho |
| 5 | Las reglas 11 y 12 mezclaban búsqueda fallida y búsqueda sin resultados | `rules.ts`, `pipeline.ts` | Alta | Explicación confusa; abstención atribuida a la causa equivocada |
| 6 | La reformulación de la IA podía perder una negación o cambiar una cifra sin control; las preguntas se analizaban como afirmaciones; no se unían duplicados | `pipeline.ts` (extract) | Alta | El análisis comprobaba una afirmación distinta de la escrita |
| 7 | Un resultado provisional podía mostrar confianza alta (algunas marcas de provisional se añaden tras la validación de coherencia) | `consistency.ts`, `pipeline.ts` | Media | Contradicción visible entre certeza y provisionalidad |
| 8 | El dato oficial provisional no se avisaba en las limitaciones | `pipeline.ts` | Media | Se daba por definitivo un dato revisable |
| 9 | La confianza del lector de imágenes se mostraba como cifra («87 de 100») sin calibración | `app.js` | Baja | Precisión aparente inexistente |
| 10 | Versiones desincronizadas: README «1.0.0», «Cómo funciona» «versión 2.6», «Calidad» «Versión 3.0» | `README.md`, `metodo.html`, `calidad.html` | Baja | Documentación que no refleja el código |

Revisado sin cambios: la regla 13 (refutar con un principio científico) solo actúa si el Motor 1 lo clasifica como imposible y hay artículos con cita literal comprobada; es evidencia documental, no plausibilidad. La regla 6 (en disputa) y la 15 (respaldo de referencia) ya eran provisionales y la 3.3 las separó de la prueba directa.

## B. Cambios realizados (implementados en la rama)

| Problema | Archivo | Modificación | Justificación |
| --- | --- | --- | --- |
| 1 | `src/core/proposition.ts` | Nuevas diferencias: sujeto (nombres propios), alcance, aproximación, evidencia, confirmación; más lugares | Prompt §4.1–4.2 |
| 2 | `proposition.ts`, `factcheck-match.ts`, `rules.ts`, `pipeline.ts` | `matchLevel` y `factcheckMatch`; solo «exacta» y «sustancial» pueden ser prueba (`isStrong`) | Prompt §4.3 |
| 2 | `engines.ts`, `app.js` | Correspondencia «Otro hecho» visible en las evidencias | Transparencia |
| 3 | `evidence-purpose.ts`, `pipeline.ts` (`applyEvidenceGuards`) | `isConcreteEvent`: ciencia y referencia no verifican un acontecimiento concreto | Prompt §3, §5.4 |
| 4 | `pipeline.ts`, `rules.ts` | Titulares sobre otro hecho pasan a neutros; la regla 14 los excluye y su texto reconoce que la independencia es estimada | Prompt §6 |
| 5 | `rules.ts`, `pipeline.ts` | `coverage.failed`; textos de «búsqueda fallida» frente a «sin resultados»; «no encontrar pruebas no demuestra que sea falsa» | Prompt §3 (Motor 2), §8.1 |
| 6 | `pipeline.ts` (extract) | La normalización no puede cambiar el sentido (se usa la frase original), `questionType`, unión de duplicados | Prompt §10 |
| 7 | `consistency.ts`, `pipeline.ts` | Provisional ⇒ confianza no «alta» (validación y control final) | Prompt §8.4 |
| 8 | `pipeline.ts` | Aviso de dato oficial provisional | Prompt §7 |
| 9 | `app.js` | Calidad de lectura cualitativa | Prompt §8.3 |
| — | `explain.ts`, `app.js`, `report-core.js`, `i18n.js` | Cuarta pregunta «Por qué este resultado»; aviso cuando las fuentes comparten origen | Prompt §9 |
| 10 | `README.md`, `metodo.html`, `calidad.html`, `CHANGELOG.md` | Versión vigente 3.4.0 sin reescribir versiones anteriores; método actualizado | Prompt §13 |

Propuestas no implementadas: identidad del archivo en vídeos e imágenes (prompt §4.4; requiere comparar archivos y no hay fuente para ello), autoría y URL canónica en la procedencia (los datos de GDELT no los incluyen), alcance de los estudios por población (requeriría leer el texto completo de los artículos).

## C. Pruebas

| Tipo | Resultado |
| --- | --- |
| TypeScript | Sin errores |
| Vitest (deterministas, IA y fuentes simuladas) | 376 superadas, 4 omitidas (requieren IA real) |
| Nuevas de la rama (`tests/v34.test.ts`) | 28 de 28 (4 fallaron en la primera ejecución y revelaron errores reales: Australia no se reconocía como lugar, Mérida se tomaba por un nombre de persona, «vio» no se detectaba como pasado y una prueba usaba un dominio reservado) |
| Regresión de los 15 JSON (`regresion-bateria.test.ts`, deterministas) | 7 de 7 |
| Banco B01–B43 (formato y coherencia de etiquetas) | Superado |
| Playwright (ordenador y móvil, modo demostración) | 72 superadas |
| `wrangler deploy --dry-run` | Correcto (1049 KiB) |
| **15 JSON con IA y fuentes reales** | **Pendiente**: este entorno no tiene acceso a Workers AI ni a las API externas |
| **Banco B01–B43 con IA real (`EVAL_REAL=1`)** | **Pendiente**, por el mismo motivo |
| Métricas (precisión, falsos positivos y negativos, abstención) | **Pendientes**: requieren los lotes etiquetados pasados con esta versión |

## D. Comparación antes y después (escenarios deterministas, no IA real)

| Caso | 3.2 | 3.3 | Rama 3.4 | ¿Mejora? | Observaciones |
| --- | --- | --- | --- | --- | --- |
| Tiburón: costas españolas / australianas | Desmiente | Desmiente | Contexto | Sí | Otro lugar |
| Protagonista distinto | Desmiente | Desmiente | Contexto | Sí | Nombres propios |
| «Algunas» / «todas» | Desmiente | Desmiente | Contexto | Sí | Alcance |
| «Un 20 %» / «hasta un 20 %» | Desmiente | Desmiente | Contexto | Sí | Aproximación |
| «Fue visto» / «confirmado» | Desmiente | Desmiente | Contexto | Sí | Confirmación |
| «Reduce» / «no ha demostrado reducir» | Contexto | Contexto | Contexto | Igual | Ya se detectaba |
| Control: misma afirmación | Desmiente | Desmiente | Desmiente | Igual | Correcto |
| Reformulación que pierde el «no» | La acepta | La acepta | Usa la frase original | Sí | Extracción fiel |
| Pregunta | Hecho | Hecho | No verificable | Sí | No se convierte en afirmación |
| Afirmación repetida | 2 afirmaciones | 2 | 1 | Sí | Duplicados |
| Suceso concreto plausible sin documentos | No verificado | No verificado | No verificado | Igual | Correcto en las tres |
| Verificación de otro año, otra cifra, otro lugar | Desmiente | Contexto | Contexto | Sí (desde la 3.3) | |
| Nota de agencia en dos medios (regla 14) | Verdadero | No demostrado | No demostrado | Sí (desde la 3.3) | |
| Paro de Andalucía, de mujeres o de un mes frente al dato nacional, total o anual | Verdadero | No verificado | No verificado | Sí (desde la 3.3) | No comparable |

Casos del prompt §12.4 (científicos verdaderos, microchips, tiburones de Jamaica, Gran Muralla, delfines del Guadiana, abstenciones): sus pruebas deterministas siguen superándose en la rama; **la reejecución con modelos y fuentes reales está pendiente** y no se presenta ningún resultado de ella.

## E. Problemas pendientes

- Medir con IA real: pasar los lotes 1–5 y los 15 JSON con la rama y con la 3.3 y comparar aciertos, falsos «Bulo» y abstenciones.
- La comparación sigue siendo léxica: no entiende sinónimos, paráfrasis ni cifras escritas con letras; los nombres propios se detectan por mayúsculas.
- Mayor prudencia implica más abstenciones posibles; hay que vigilar las injustificadas en los lotes.
- La detección de acontecimiento concreto es por patrones (tiempo pasado con fecha o lugar); puede fallar en frases poco habituales.
- Identidad de vídeos e imágenes, autoría y URL canónica no se pueden comprobar con los datos actuales.
- La confianza sigue sin calibrar: se muestra en niveles y así debe seguir hasta tener casos revisados.

## F. Valoración global

| Dimensión | ¿Mejora? | Base |
| --- | --- | --- |
| Razonamiento científico | Sí, en la frontera general/concreto | Ciencia y referencia ya no verifican sucesos concretos |
| Correspondencia semántica | Sí | Cinco niveles y más tipos de diferencia; casos C1–C5 |
| Calidad documental | Sí | Prensa sobre otro hecho ya no corrobora |
| Independencia de las fuentes | Parcial | La 3.3 detecta agencias; la rama reconoce cuándo la independencia es solo estimada |
| Integración de motores | Igual, verificada | Lo plausible no se convierte en verdadero; abstenerse no se convierte en falso |
| Veredictos | Sí | Menos falsos desmentidos por coincidencias de tema |
| Reconocimiento de incertidumbre | Sí | Búsqueda fallida frente a sin resultados; provisional ⇒ confianza no alta |
| Transparencia | Sí | Cuarta pregunta, «Otro hecho», origen compartido, documentación sincronizada |

Estas valoraciones se basan en pruebas deterministas. Si mejoran los resultados con IA real no se sabrá hasta ejecutar los lotes.

## G. Estado de los cambios

- **Implementados y probados (deterministas):** todos los de la tabla B.
- **Implementados, pero no probados completamente:** todos, en cuanto a su efecto con IA y fuentes reales.
- **Propuestos, no implementados:** identidad de vídeos e imágenes, autoría y URL canónica, alcance poblacional de los estudios.
- **Pendientes por limitaciones técnicas:** reejecución real de los 15 JSON y del banco B01–B43, y las métricas de precisión.
