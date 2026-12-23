# Lote 2 · Resultados con la versión anterior a la 3.1

Fecha: 23/12/2026. 50 casos. Columna H: etiqueta de la persona anotadora; columna I: resultado de VER-ÍA (versión publicada antes de la 3.1). Se compara con la referencia de cada caso (columna «observaciones»).

## Resumen

| Resultado de VER-ÍA frente a la referencia | Casos |
| --- | --- |
| Acierta | 13 |
| «No verificado» (se abstiene) | 23 |
| Sin resultado o no pudo leer el enlace | 11 |
| **Error grave** (dice lo contrario de la referencia) | **3** |

Los 3 errores graves:

| Caso | Referencia | VER-ÍA | Causa | Corregido en 3.1 |
| --- | --- | --- | --- | --- |
| L2-013 Vacunas de ARN y ADN | Falso | Verdadero + No verificado | Se partió la frase y una parte salió «Verdadero»; en salud podía confirmarse con prensa o un estudio aislado | Sí |
| L2-043 Mezclar fruta | Falso | Verdadero + No verificado | No se reconocía como tema de salud; dos medios bastaban para confirmar | Sí |
| L2-044 Vacuna de la varicela (inglés) | Verdadero | Bulo + otras | Se analizó el enlace de Full Fact, que menciona el bulo para desmentirlo | Sí (aviso de página de verificador) |

## Otras causas

- **«0 afirmaciones analizadas»** (L2-021, L2-025, L2-035): la IA no copió la frase letra a letra y se descartaba. Corregido.
- **Texto ajeno al leer el enlace** (L2-039, L2-042, L2-046, L2-047, L2-049): en EFE Verifica se leía un titular destacado de otra noticia. Corregido.
- **«No se pudo leer la página»** (L2-024, L2-031, revista de la Seguridad Social): la página carga su contenido con JavaScript o lo bloquea; no se elude. Pega el texto.
- **Colesterol como «Opinión»** (L2-018). Corregido.
- **Datos estadísticos** (6 de 8 «No verificado»): VER-ÍA solo tiene series anuales (Eurostat e IPC del INE). No tiene paro registrado mensual, PIB trimestral, población trimestral ni paro mensual de Eurostat. Es la principal mejora pendiente (3.2).
- **Desmentidos muy recientes** (11 «No verificado»): la base de Google Fact Check tarda en recoger las verificaciones de noviembre y diciembre. Abstenerse es lo correcto, pero baja la cobertura.

## Sobre la anotación

- En los casos estadísticos, la columna «observaciones» ya da la respuesta (cifra real o cambiada): la etiqueta debe ser `verdadero` o `falso`, no `no_verificado`.
- Hay etiquetas de la persona anotadora que no coinciden con la referencia: L2-023 (peste porcina, es verdadero), L2-043 (mezclar fruta, es falso) y L2-025 (Casa Real, es verdadero). Conviene revisarlas abriendo el enlace.
- Para el resultado de VER-ÍA usa la columna `veredicto_verificaia`, y deja `etiqueta_anotador_2` para una segunda persona.
- Analiza el **texto** del caso (columna D), no el enlace de referencia: el enlace es la respuesta (el desmentido), no el bulo.

## Siguiente paso

Repetir los lotes 1 y 2 con la versión 3.1 y pasar el lote 3 con ella. Solo así las métricas describen la versión que se va a publicar.
