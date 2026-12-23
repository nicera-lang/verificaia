# Lote 1 · Análisis de la anotación (antes de pasar los casos por VER-ÍA)

Fecha: 22/12/2026. Archivo: `lote-1_etiquetado_corregido.csv` (50 casos), normalizado en `eval/corpus/lote-1.csv`.

Anotador 1: persona investigadora. Anotador 2: ChatGPT, buscando cada noticia en la web.

## 1. Normalización de etiquetas

Se han unificado plurales, femeninos y mayúsculas, sin cambiar el sentido de ninguna etiqueta:
«bulos» → `bulo`, «falsos» → `falso`, «verdadera» o «VERDADERO» → `verdadero`, «no verificados» → `no_verificado`, «opinión» → `opinion`. El script `metricas-corpus.mjs` ya acepta estas formas.

Hay dos casos con una etiqueta que no existe para una afirmación: **L1-043** y **L1-049** («desinformacion»). Desde la 2.14, «Contiene desinformación» es la **valoración del texto completo**, no la etiqueta de una afirmación. Hay que poner `bulo`, `falso`, `enganoso` o `no_verificado`, según el caso.

## 2. Acuerdo entre anotadores

| Medida | Resultado | Objetivo |
| --- | --- | --- |
| Kappa de Cohen (12 etiquetas) | 0,33 | ≥ 0,70 |
| Kappa contando «Bulo» = «Falso» | 0,41 | ≥ 0,70 |
| Coincidencia con la referencia del caso: anotador 1 | 32 de 50 | — |
| Coincidencia con la referencia del caso: anotador 2 | 49 de 50 | — |

La referencia es la fuente que figura en el propio caso (el desmentido o el dato oficial), agrupada en cuatro lados: falso, verdadero, con matices y no factual.

El acuerdo está por debajo del objetivo. El motivo no es que el criterio sea ambiguo: casi todos los desacuerdos vienen del anotador 1 y se apartan de la referencia del propio caso.

## 3. Casos que conviene revisar (anotador 1 frente a la referencia)

| Caso | Anotador 1 | Anotador 2 | Referencia del caso | Posible causa |
| --- | --- | --- | --- | --- |
| L1-004 | verdadero | no_verificado | Maldita.es: Alerta (necesita matices) | Lo que se dice es solo cierto en parte → `enganoso` o `no_verificado` |
| L1-005 | opinion | bulo | Maldita.es: Falso | Foto falsa, no es una opinión |
| L1-007 | bulo | verdadero | Maldita.es: Verdadero | Etiqueta invertida |
| L1-016 | bulo | opinion | Predicción | Debería ser `prediccion` (los dos se equivocan) |
| L1-019 | no_verificado | verdadero | Maldita.es: Verdadero | |
| L1-020 | opinion | verdadero | Reglamento (UE) 2024/1689, art. 50 | Es un dato normativo |
| L1-021 | opinion | falso | Maldita.es: Desinfo | |
| L1-022 | bulo | verdadero | OFSP de Suiza (vía Maldita.es) | Etiqueta invertida |
| L1-024 | bulo | verdadero | Maldita.es (confirma) | Etiqueta invertida |
| L1-026 | no_verificado | **verdadero** | Polígrafo: Falso | **Aquí el que falla es el anotador 2** |
| L1-028 | no_verificado | falso | Full Fact: False | |
| L1-032 | verdadero | falso | Cifra cambiada (real: 10,18 %) | Etiqueta invertida |
| L1-036 | opinion | no_verificado | Maldita.es: Alerta | |
| L1-037 | falso | verdadero | INE (cifra real) | Etiqueta invertida |
| L1-039 | bulo | no_verificado | Maldita.es: Alerta (sin pruebas) | `no_verificado` es más fiel |
| L1-042 | no_verificado | falso | Maldita.es: Falso | |
| L1-046 | falso | verdadero | INE (cifra real) | Etiqueta invertida |
| L1-049 | desinformacion | no_verificado | Maldita.es: Contexto | Etiqueta no válida |

En seis casos (007, 022, 024, 032, 037 y 046) la etiqueta parece **invertida**. Puede que se anotara «¿es un bulo el desmentido?» o que se anotara el tipo de caso en lugar del contenido. Conviene revisarlos antes de acordar.

También hay 7 casos en los que uno pone `bulo` y el otro `falso`. No es un error: en las métricas cuentan como el mismo lado. Para acordar, usad `bulo` cuando hay un desmentido de un verificador y `falso` cuando lo contradice un dato oficial.

## 4. Nota metodológica sobre el anotador 2

ChatGPT no es una segunda persona independiente. Tiene sus propios sesgos y puede haber encontrado los mismos desmentidos que VER-ÍA. Para el informe interno, y para un artículo, conviene:

- describirlo como **anotación asistida por IA** (indicando el modelo, la fecha y la instrucción usada) y no como acuerdo interjueces humano;
- usarlo como **contraste externo de búsqueda**, que es para lo que se ha usado;
- para publicar, que una **segunda persona** anote al menos una submuestra (por ejemplo, 20 % de los casos) y calcular la kappa entre las dos personas.

## 5. Siguiente paso

1. El anotador 1 revisa los 18 casos de la tabla y corrige L1-043 y L1-049.
2. Se rellena `etiqueta_acordada` (la decisión final es vuestra, no de la herramienta).
3. Después se pasan los 50 casos por VER-ÍA y se apuntan `veredicto_verificaia`, `base_mostrada` y `segundos`.
4. `node scripts/metricas-corpus.mjs eval/corpus/lote-1.csv` genera el informe.

VER-ÍA aún no ha analizado ningún caso de este lote: las columnas de la herramienta están vacías.
