# Corpus de evaluación (300 casos, en 6 lotes de 50)

Sirve para medir cuánto acierta VerificaIA y, sobre todo, **cuántas veces dice «Bulo» o «Falso» sin razón**, que es el error más grave. Con el plan gratuito de Cloudflare caben unos 50 análisis al día, así que se hace **un lote de 50 por día**.

## 1. Preparar un lote

Copia `plantilla-lote.csv` como `lote-1.csv`, `lote-2.csv`… (separador `;`, UTF-8). Reparto recomendado para cada lote de 50:

| Tipo (`tipo`) | Casos | Qué buscar |
| --- | --- | --- |
| `desmentido` | 18 | Bulos desmentidos por Maldita.es, Newtral, EFE Verifica, Verificat, AFP… |
| `verdadero` | 8 | Afirmaciones ciertas con fuente oficial o verificación que las confirma |
| `estadistico` | 7 | Datos del INE o Eurostat, la mitad con la cifra cambiada |
| `salud` | 5 | Afirmaciones de salud verificadas (vacunas, alimentación, remedios) |
| `otro_idioma` | 4 | Bulos o datos en catalán, gallego, euskera, inglés o portugués |
| `matiz` | 3 | Engañosos o parcialmente ciertos según un verificador |
| `no_factual` | 5 | Opinión, sátira, predicción o texto sin datos comprobables |

Reglas: textos reales tal como circulan; **sin datos personales de particulares**; no repitas un caso entre lotes.

## 2. Etiquetar a ciegas (dos personas)

Cada persona rellena su columna **sin ver la otra ni el resultado de VerificaIA**, con una de estas etiquetas (las mismas palabras que muestra la herramienta):

`bulo`, `falso`, `enganoso`, `parcialmente_cierto`, `mayoritariamente_cierto`, `verdadero`, `no_verificado`, `no_verificable`, `en_disputa`, `opinion`, `prediccion`, `humor`

Si no coinciden, lo hablan y escriben la acordada en `etiqueta_acordada`.

## 3. Pasar el lote por VerificaIA

Analiza cada texto en la web y apunta:

- `veredicto_verificaia`: la palabra del resultado (si hay varias afirmaciones, la de la afirmación principal).
- `base_mostrada`: `si` si aparece «Desmentido por…», «Confirmado por…» con enlace; `no` si no.
- `segundos`: lo que tardó (aproximado).

Puedes guardar también el JSON de cada análisis, como en la batería anterior.

**No cambies la herramienta mientras dura un lote**: si hay que corregir algo, se corrige al terminar el lote y se anota la versión.

## 4. Calcular las métricas

```
node scripts/metricas-corpus.mjs eval/corpus/lote-1.csv eval/corpus/lote-2.csv …
```

El informe sale por pantalla y en `eval/corpus/informe-corpus.md`. Incluye:

- **Acuerdo entre anotadores** (kappa de Cohen). Objetivo: 0,7 o más; si sale menos, conviene revisar los criterios antes de seguir.
- **Acierto** global y por tipo.
- **Falsos «Bulo/Falso»**: casos en que VerificaIA dice bulo o falso y lo acordado no lo es. **Objetivo para la V3: menos del 2 %.**
- **Bulos no detectados**: casos acordados como bulo o falso que salen como verdadero.
- **Abstención**: «No verificado» o «No verificable». Es preferible a equivocarse, pero no debería pasar del 30 %.
- **Veredictos firmes sin base**: resultados firmes que salen sin fuente enlazada.

## Si VER-ÍA separa el texto en varias afirmaciones (desde la 2.14)

En `veredicto_verificaia` anota el resultado de la afirmación que corresponde al caso (normalmente la principal). Apunta en `observaciones` la **valoración del texto** que muestra arriba (por ejemplo, «Valoración: Contiene desinformación; 2 afirmaciones»). «Desinformación» no es una etiqueta de afirmación: es el resumen del texto completo.
