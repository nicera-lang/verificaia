# Lote 1 · Resultados de VER-ÍA (versión anterior a la 3.1)

Fecha: 23/12/2026. **Corrección:** la columna «etiqueta_anotador_1» del lote 1 contiene los resultados de la herramienta, no una anotación humana. Este análisis sustituye a `analisis-anotacion-lote-1.md`, que los trató por error como anotación.

## Resumen frente a la referencia de cada caso

| Resultado | Casos |
| --- | --- |
| Acierta | 32 |
| «No verificado» (se abstiene) | 4 |
| Etiqueta no válida en la hoja («desinformacion») | 2 |
| Error grave (dice lo contrario) | 8 |
| Hecho clasificado como opinión | 4 |

Errores graves (dice lo contrario de la referencia):

| Caso | Referencia | VER-ÍA | Causa | Corregido |
| --- | --- | --- | --- | --- |
| L1-022 Suiza recomienda la mamografía desde los 50 | Verdadero | Bulo | Heredó el «Falso» de «Suiza prohíbe la mamografía» | 3.2 |
| L1-024 El recuento lo hacen las mesas | Verdadero | Bulo | Heredó el «Falso» de «Indra hace el recuento» | 3.2 |
| L1-007 La foto de Messi con Lamine Yamal es real | Verdadero | Bulo | Probablemente la misma causa (hay que repetirlo) | 3.2 (a comprobar) |
| L1-016 La vivienda bajará un 20 % el año que viene | Predicción | Bulo | Se comparó una predicción con datos | 3.2 |
| L1-032 Paro del 14,2 % en el tercer trimestre (cifra cambiada) | Falso | Verdadero | Faltaba la EPA trimestral | 3.2 |
| L1-037 Inflación subyacente del 2,6 % | Verdadero | Falso | Se comparó con el IPC general | 3.2 |
| L1-046 IPC del 4,0 % en noviembre | Verdadero | Falso | La serie del IPC dejó de actualizarse en 2025 | 3.2 |
| L1-004 Los inmigrantes irregulares no tienen tarjeta sanitaria | Con matices | Verdadero | Exceso de seguridad | Pendiente |

Errores de clasificación (hechos dados por opinión): L1-005 (foto de Rajoy y Fraga), L1-020 (Reglamento de IA), L1-021 (diabetes), L1-036 (aditivos E-120). Corregidos en 3.2.

**Falsos «Bulo» sobre afirmaciones verdaderas:** 3 de 13 (23 %). El objetivo es menos del 2 %. Es el error más dañino y el principal motivo de la 3.2.

## Siguiente paso

Repetir el lote 1 con la 3.2 y comprobar, uno por uno, los diez casos de las dos tablas.
