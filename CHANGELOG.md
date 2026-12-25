# Cambios

## 3.4.0 — 2026-12-23 · Auditoría integral (rama `mejora/auditoria-integral`, sin publicar)

**Cambia el análisis** (política de reglas `rules-2026.12-v8`). Versión de desarrollo para comparar con la 3.3 antes de decidir si se publica.

### Corregido
- **Correspondencia en cinco niveles** (exacta, sustancial, parcial, temática, otro hecho). Solo las dos primeras pueden respaldar o desmentir. Se detectan además el cambio de protagonista (nombres propios), de alcance («algunos» frente a «todos»), cifra exacta frente a límite («un 20 %» frente a «hasta un 20 %»), ausencia de evidencia frente a evidencia de ausencia y avistamiento frente a confirmación. Más países y ciudades reconocidos como lugar (una verificación sobre Australia ya no vale para España).
- **Lo general no prueba lo concreto**: un artículo científico o una enciclopedia no confirman ni desmienten un acontecimiento concreto (qué pasó, dónde y cuándo).
- **Titulares de prensa sobre otro hecho** (otra fecha, otro lugar, otro protagonista u otra cifra) ya no cuentan para la regla de dos medios.
- **Búsqueda fallida frente a búsqueda sin resultados** (reglas 11 y 12): se dice qué servicio no respondió; ninguna de las dos indica falsedad.
- **Extracción**: si la reformulación de la IA pierde una negación o cambia una cifra, una fecha, un lugar, una condición o la modalidad, se usa la frase original; las preguntas no se analizan como afirmaciones (salvo «¿Sabías que…?»); se unen afirmaciones repetidas con otras palabras.
- **Coherencia**: un resultado provisional nunca muestra confianza alta. Se avisa cuando el dato oficial usado es provisional. La confianza del lector de imágenes se muestra como nivel, no como cifra no calibrada.
- **Documentación sincronizada**: README, «Cómo funciona» y «Calidad» indican la versión vigente sin reescribir las anteriores.

### Añadido
- Explicación con una cuarta pregunta: «Por qué este resultado»; si las fuentes comparten origen, se dice.
- Correspondencia «Otro hecho» en las evidencias.
- 28 pruebas deterministas nuevas (`tests/v34.test.ts`).

## 3.3.0 — 2026-12-23 · Precisión y fiabilidad: misma proposición, fuentes en tres niveles y comparabilidad

**Cambia el análisis** (política de reglas `rules-2026.12-v7`). Los lotes deben pasarse con esta versión.

### Corregido
- **Una verificación de otro año, otra cifra u otro lugar contaba como prueba.** Nuevo módulo `proposition.ts`: la afirmación y lo revisado deben coincidir en polaridad (con dobles negaciones y la concordancia negativa del castellano: «no tiene ningún efecto» es una sola negación), cifras y unidades (porcentaje frente a puntos), fechas, lugar, condiciones («solo si…») y modalidad («puede causar» no es «causa»). Si difieren, la verificación es contexto y se dice en qué difiere. En titulares de desmentido («No, …») solo se comparan fecha y lugar.
- **Fuentes desconocidas marcadas como dudosas.** Tres niveles: fiable, no evaluada (VER-ÍA no la conoce o le falta la fecha o la conclusión: no es una acusación) y dudosa (motivo concreto: sin https, retractada). Una fuente no evaluada o dudosa nunca es prueba concluyente.
- **La calidad del estudio se mezclaba con la fiabilidad de la fuente.** Un caso clínico o una carta en PubMed es una fuente fiable con un diseño de bajo nivel: cuenta como señal, no como prueba.
- **El respaldo de Wikipedia aparecía como «Respalda directamente».** Ahora es «Respaldo provisional (no es una verificación primaria)» en las evidencias, en la base del veredicto («Recogido (sin verificación primaria) en Wikipedia») y en la regla 15.
- **La base de un «Falso» podía ser una fuente de contexto.** Solo puede ser una fuente que cuente como prueba y trate la misma proposición; si no la hay, el resultado es provisional.
- **Notas de agencia contadas como medios independientes.** Ahora cuentan como un solo origen los subdominios del mismo medio, los textos firmados por la misma agencia (EFE, Europa Press, AFP, Reuters, AP, Servimedia, Colpisa), una misma nota de prensa o la misma entradilla copiada.
- **Cifras oficiales comparadas con cosas distintas.** Antes de comparar se comprueba el territorio (una comunidad autónoma o una ciudad frente al dato nacional), la población (mujeres u hombres, grupos de edad), la definición (paro registrado o afiliación frente a tasa de paro de la EPA), el componente (alimentos, luz o carburantes frente al IPC general) y la frecuencia (un mes frente a un dato anual). Si no coincide: «no comparable», solo contexto.
- **Nivel de evidencia según lo que se quiere probar.** Eficacia, efecto adverso, frecuencia o existencia: un ensayo clínico no sirve para probar una frecuencia; un caso documentado muestra que algo puede ocurrir, no con qué frecuencia.
- **Reflujo a 320 px de la página de estado** (WCAG 1.4.10): la lista pasa a una columna en pantallas estrechas.

### Añadido
- **«¿Por qué?» en tres preguntas** en cada resultado y en el informe: qué se ha podido comprobar, qué lo sostiene (prueba directa, respaldo provisional o solo contexto) y qué sigue sin demostrarse.
- Informe: tabla de triangulación, aviso de desfase temporal y las tres preguntas.
- Enlace compartido: resumen de la triangulación (sentido y número de tipos de fuente que coinciden).
- Las calificaciones «Alerta», «Contexto», «Necesita contexto», «Desinformación» y «Descontextualizado» de los verificadores se leen como «Engañoso».
- Traducciones (catalán, gallego, euskera, inglés) de la valoración global, la triangulación, «¿Cuántas cosas comprueba VER-ÍA?» y las tres preguntas.
- Métricas sin contenido: número de titulares de verificadores encontrados por la búsqueda directa (`double4`) y apartado en `scripts/metricas-uso.mjs`.
- Etiqueta «no evaluada» en las evidencias y en el informe.
- 28 pruebas deterministas nuevas (`tests/v33.test.ts`) y una prueba de extremo a extremo.

## 3.2.0 — 2026-12-23 · Triangulación, series mensuales y trimestrales, y errores del lote 1

**Cambia el análisis.** Conviene repetir los lotes 1 y 2 con esta versión.

### Corregido (errores graves del lote 1)
- **El IPC de 2026 se comparaba con una serie que ya no se actualiza.** El INE pasó el IPC a base 2025 en enero de 2026 y la serie IPC251856 terminó en diciembre de 2025. Ahora se usa IPC290750 (comprobada: noviembre de 2026, 4,0 %).
- **La inflación subyacente se comparaba con el IPC general** («2,6 %» salía «Falso»). Nueva serie de subyacente IPC292510 (noviembre de 2026, 2,6 %), y la general excluye «subyacente».
- **Una cifra trimestral se comparaba con la media anual** (paro del 14,2 % en el tercer trimestre salía «Verdadero»). Con un mes o un trimestre en la afirmación, ya no se usa la serie anual.
- **El «Falso» de un desmentido se trasladaba a afirmaciones verdaderas del mismo tema** («En Suiza se recomienda la mamografía desde los 50» heredaba el «Falso» de «Suiza prohíbe la mamografía»; lo mismo con el recuento de votos). La conclusión del verificador se aplica a la afirmación revisada, no a su titular, que suele contener el dato correcto; y la afirmación de la persona debe estar contenida en lo revisado.
- **Hechos clasificados como opinión** (una foto, una norma, un estudio): sin marcas de opinión («creo», «debería», «el mejor»…) y con marcas de hecho, se analizan como hechos.
- **Predicciones desmentidas como bulo** («el año que viene la vivienda bajará un 20 %, ya lo veréis»): una predicción sin fuente se trata como predicción.

### Añadido
- **Series mensuales y trimestrales** comprobadas en las APIs oficiales: EPA trimestral (total y menores de 25 años; INE EPA452434 y EPA452436), población a 1 de enero, abril, julio y octubre (INE ECP320), paro mensual de Eurostat (une_rt_m) y PIB trimestral de Eurostat (namq_10_gdp, sobre el trimestre anterior y el mismo trimestre del año anterior). Se entienden «tercer trimestre de 2026», «T3 2026» y «a 1 de octubre de 2026».
- **Triangulación.** Cada afirmación muestra una tabla con lo que dice cada tipo de fuente (verificadores, datos oficiales, ciencia, prensa, referencia) y un resumen: coinciden varios tipos, solo se pronuncia uno o se contradicen (en ese caso el resultado es provisional).
- **Búsqueda directa en verificadores**: además de la base de Google Fact Check, el navegador busca titulares en Maldita.es, Newtral, EFE Verifica, Verificat, AFP Factual, Full Fact, Polígrafo y Chequeado (GDELT) para encontrar desmentidos recientes. Un resultado que solo se apoya en titulares es provisional. El análisis tarda unos 5 segundos más por afirmación (GDELT admite una consulta cada 5 segundos).
- **Más casos de evaluación**: lote 4 (FakeDeS, IberLEF 2021, CC BY 4.0) y lote 5 (X-Fact a partir de Chequeado; uso interno, licencia de datos no indicada: no se publica).
- Método: apartado «Triangulación» y fuentes actualizadas.

## 3.1.0 — 2026-12-23 · Correcciones del lote 2 de evaluación

**Cambia el análisis** (reglas y extracción): los lotes 1 y 2 se pasaron con una versión anterior y conviene repetirlos con esta.

### Corregido
- **Bulos de salud dados por «Verdadero»** (vacunas de ARN y ADN; mezclar fruta). En salud, que lo publiquen dos medios ya no confirma nada (regla 14), y un estudio aislado (que no sea una revisión, un metaanálisis, un ensayo o una guía) ya no basta para dar algo por cierto o falso (regla 15). Política de reglas `rules-2026.12-v6`.
- **Temas de salud que no se detectaban** (colesterol, digestión, «detox», ADN, agua alcalina, wifi…): ahora se buscan en la literatura científica (PubMed y reservas) y se tratan como tema sensible.
- **«El colesterol alto es una mentira» salía como opinión.** Una afirmación de salud o ciencia con «es mentira», «provoca», «cura», «no supone»… se analiza como hecho.
- **«0 afirmaciones analizadas».** Si la IA no copiaba la afirmación letra a letra, se descartaba. Ahora se busca la frase del texto que le corresponde y, en un mensaje corto, se analiza el texto entero.
- **Una frase ya no se parte en trozos obvios** («existen vacunas de ARN» + «alteran el ADN»): la instrucción de extracción lo prohíbe (extract-v5).
- **Lectura de enlaces:** se mostraba siempre el mismo titular ajeno (p. ej., en EFE Verifica) porque se tomaba la primera etiqueta `<article>` de la página, que era un destacado. Ahora se elige el bloque con más texto propio de la noticia.
- **Polígrafo** usa ahora el dominio `poligrafo.iol.pt`: se añade a la lista de verificadores (antes sus verificaciones salían como fuente dudosa).
- **«Analizar otro texto»** deja el formulario vacío (texto, enlace, archivos y fecha).

### Añadido
- **Enlace de una verificación:** si la página es de un verificador conocido, VER-ÍA lo avisa y la valoración del texto dice «Es una verificación publicada», en lugar de «Contiene desinformación».
- **«¿Cuántas cosas comprueba VER-ÍA?»** en el formulario: un mensaje suele ser una afirmación; una noticia entera, varias, con la valoración del conjunto; y el enlace de un desmentido no es el bulo.
- Límite de 60 análisis al día por persona mientras dura la evaluación (bájalo a 20 al lanzar).

## 3.0.0 — 2026-12-22 · Versión de prueba pública

Primera versión abierta al público para recoger opinión durante las Navidades. **El análisis de cada afirmación no cambia** respecto a la 2.14 (mismas fuentes, reglas y modelo).

### Añadido
- **Aviso de versión de prueba** en la portada y **cuestionario de opinión** (formulario externo, unos 3 minutos) enlazado desde el aviso y después de cada resultado. El enlace se configura con `FEEDBACK_URL` en `wrangler.toml`; vacío, no se muestra. Solo se acepta una dirección https.
- **Ejemplos de estas fechas** en la portada: el truco de la Lotería de Navidad, el SMS de un paquete y el frío y los resfriados.
- **Un solo campo para empezar** (informe, apartado G): si pegas solo un enlace en el cuadro de texto, la herramienta pasa a «Enlace a una noticia» y lo avisa.
- **Posible desajuste temporal** (informe, apartado H): si la fuente que sostiene un resultado es más de un año anterior a la fecha del contenido, se avisa de que conviene comprobar que hable del mismo hecho. No cambia el resultado.
- **Banco de pruebas:** 5 casos adversarios de inyección de instrucciones (categoría 15), que se ejecutan con la IA real en la comparación de modelos.
- **Pruebas de seguridad:** mutación y entradas aleatorias en el fragmento de los enlaces compartidos; validación del enlace del cuestionario.
- **Calidad:** apartado «Estado de la versión 3.0» con los criterios hechos y pendientes.

### Cambiado
- **Límites para la prueba pública:** 20 análisis al día por persona (antes 60, para la evaluación) y un **tope común de 200 al día** (antes sin tope), por debajo de la cuota gratuita de Workers AI medida (unas 160–320 verificaciones). Al llegar al tope, la web pide volver mañana.
- Privacidad y EIPD 1.2: el cuestionario es voluntario, anónimo, en Google Forms, y las respuestas se borran como máximo el 30/06/2027.

## 2.14.0 — 2026-12-22

Claridad del resultado y borrado. **El análisis de cada afirmación no cambia** (mismas fuentes, reglas y modelo): solo cambia cómo se resume y se presenta.

### Añadido
- **Valoración del texto completo.** Cuando un texto tiene varias afirmaciones, arriba aparece una valoración de conjunto: «Contiene desinformación» si al menos una es un bulo o un dato falso (aunque el resto sea cierto); «Contiene información engañosa»; «Sin desinformación detectada»; «Comprobado solo en parte»; «No se ha podido comprobar»; «No contiene datos comprobables». Incluye el motivo («1 de 3 afirmaciones…»), qué hacer y un desglose con enlace a cada afirmación.
- **«¿Qué significa esta valoración?»**: explica qué es una afirmación, por qué basta un dato falso y qué es desinformación según la Comisión Europea (Plan de Acción de 2018: información verificablemente falsa o engañosa), sin atribuir intención a nadie.
- **Aprende › Desinformación, bulo e información errónea**: definiciones (Comisión Europea, 2018; La Moncloa, 2025) y la tabla de cómo se resume el texto.
- La valoración también aparece en el texto y la tarjeta para compartir, en la página del enlace compartido, en el informe, en la lectura en voz alta y en la exportación JSON (`valoracion_texto`).
- Corpus: `metricas-corpus.mjs` acepta plurales, femeninos y mayúsculas («bulos», «verdadera», «VERDADERO»…) y calcula también la kappa contando «Bulo» y «Falso» como la misma etiqueta. Análisis de la anotación del lote 1 en `eval/corpus/analisis-anotacion-lote-1.md`.

### Cambiado
- **«Borrar este análisis»** borra ese análisis del historial, su enlace al informe y el contenido del formulario (texto, enlace y archivos), y deja el formulario listo para un análisis nuevo. El resto del historial y las preferencias se conservan. Se puede **deshacer** hasta el siguiente análisis.

### Pendiente
- Los textos del motivo y de la ayuda solo están en castellano; el rótulo «Valoración del texto» está traducido.

## 2.13.0 — 2026-12-22

Accesibilidad y documentación. **El análisis no cambia** (mismas fuentes, reglas y modelo), así que se puede publicar durante la evaluación sin alterar la medición.

### Añadido
- **«Escuchar el resultado»:** lee en voz alta, con la voz del propio dispositivo, qué dice cada afirmación, el resultado, el porqué, la fuente y el consejo. Se puede parar. Traducido al catalán, gallego, euskera e inglés.
- **Pruebas de accesibilidad ampliadas** (`e2e/accesibilidad.spec.ts`): uso solo con teclado, reflujo a 320 px en todas las páginas y en el resultado, zoom al 200 %, movimiento reducido, tamaño mínimo de los controles (WCAG 2.5.8), orden de los títulos y lo que anunciaría un lector de pantalla.

### Corregido
- Dos tablas anchas (la rúbrica de «Materiales para docentes» y la de tratamientos de datos de «Privacidad») obligaban a desplazar la página a 320 px. Ahora todas las tablas se desplazan dentro de su propio recuadro, accesible con teclado.

### Documentado
- **Verificadores:** lista contrastada el 22/12/2026 también con el registro de la IFCN. Maldita.es y Science Feedback siguen como miembros verificados del EFCSN. ColombiaCheck, Observador, Le Monde y RTVE Verifica no figuran hoy en ninguno de los dos registros: se decidirá tras la evaluación si siguen en la lista.
- Declaración de accesibilidad actualizada.

## 2.12.0 — 2026-12-21

Últimos ajustes antes de la evaluación con 300 casos.

### Corregido
- **Prensa (GDELT) que fallaba casi siempre:** GDELT limita a una consulta cada 5 segundos por dirección IP y los servidores de Cloudflare comparten dirección con muchas otras aplicaciones. Ahora la consulta la hace el navegador de la persona (GDELT lo permite: CORS «*»), con las mismas 2–4 palabras clave, como máximo una cada 5,5 s, y pasa los titulares al análisis (`news_hint`). Si el navegador no puede, el servidor lo intenta como antes; un 429 se registra como límite. Los titulares siguen siendo evidencia indirecta (como mucho, «Verdadero» provisional con dos medios independientes). No se usa Google Noticias porque su `robots.txt` no lo permite.

### Cambiado
- `compatibility_date` de Cloudflare: 2024-12-01 → **2026-11-01** (casi dos años de correcciones del entorno). Se evita a propósito el nuevo cargador de módulos de noviembre de 2026 para no introducir riesgos antes de la evaluación.
- Política de privacidad y EIPD (versión 1.1): GDELT recibe las palabras clave desde el navegador y ve la IP de la persona, como al visitar cualquier web.

### Añadido
- **Informe de uso** (acción de GitHub «Informe de uso» y `scripts/metricas-uso.mjs`): análisis por día, peticiones y tiempo medio por ruta, resultados de las afirmaciones y errores, a partir de las métricas sin contenido. Necesita un token con el permiso «Account Analytics: Read».

## 2.11.1 — 2026-12-21

Cumplimiento normativo (apartado I de la auditoría). Solo cambian textos y marcas; el análisis es el mismo.

### Añadido
- **Edad mínima y uso con menores** en la política de privacidad y el aviso legal: uso autónomo desde los 14 años (art. 7 LOPDGDD); en centros educativos decide el centro; el modo aula no trata datos del alumnado.
- **Transparencia sobre la IA** (Reglamento (UE) 2024/1689, art. 50, aplicable desde el 2/08/2026): sección en el aviso legal; marca legible por máquinas (cabecera `x-ai-generated` en la API, campo `generado_con_ia` en el JSON descargado y `<meta name="ai-generated">` en los informes) e indicación «Resultado automático con IA» en lo que se comparte.
- **EIPD versión 1.0** (`docs/eipd.md`), enlazada desde la política de privacidad; pendiente de revisión externa y de firma.

### Corregido
- La política de privacidad aún mencionaba la clave propia (retirada en la 2.8). Ahora incluye las métricas agregadas, el modo aula, las transferencias a EE. UU. (Cloudflare y Google, Marco de Privacidad UE-EE. UU.) y que Workers AI no conserva ni usa los textos para entrenar.
- Bases jurídicas coherentes entre la política de privacidad y la EIPD.

## 2.11.0 — 2026-12-21

La herramienta pasa a llamarse **VER-ÍA** («Mira más allá del bulo»).

### Cambiado
- **Nuevo logotipo:** lupa cuyo borde superior es la escala de veredictos de la herramienta (Bulo/Falso, Engañoso, No verificado, Verdadero) y cuyo centro es un iris («ver» lo que hay detrás del bulo); mango en verde petróleo. Texto en Montserrat SemiBold convertido a contornos (licencia OFL). Versiones para fondo claro, fondo oscuro y alto contraste; favicon, iconos de app (incluido el adaptable de Android) e imagen para compartir enlaces.
- **Nombre visible:** «VER-ÍA» en títulos, textos, pies, informes, manifiesto, tarjetas para redes y traducciones. El enlace del logotipo se anuncia como «Ver-ía, inicio» para que los lectores de pantalla no lo deletreen.
- **Paleta de marca:** verde petróleo `#007565` (5,6:1 sobre blanco) como color principal y azul marino `#102640` en la tarjeta para redes y el color del navegador; en modo oscuro, verde claro `#5FD3BD`.
- Identificador ante otros servicios: `VER-IA/2.11 (antes VerificaIA; …)`. Se siguen respetando las normas `robots.txt` escritas para el nombre anterior.

### Sin cambios
- La dirección web y las claves internas del navegador (historial, preferencias), para no perder los datos guardados.

## 2.10.0 — 2026-12-21

Tercera fase del plan hacia la V3: interfaz más sencilla y modo aula.

### Añadido
- **Modo aula (Predice → Comprueba → Reflexiona):** casilla en el formulario o enlace `/?aula=1`. La clase vota antes de ver el resultado (falso, engañoso, verdadero o no se puede saber) con contadores «+» y «−»; después se comprueba y se comparan los votos con el resultado y su fuente; al final, dos preguntas de reflexión y un resumen descargable (.txt). No se envía ni se guarda ningún dato del alumnado. Enlazado desde «Aprende» y «Materiales para docentes».
- **Cancelar el análisis** en cualquier momento (el texto se conserva) y aviso si tarda más de 30 segundos.

### Cambiado
- **Portada en dos niveles:** país y fecha del contenido pasan a «Más opciones», plegado.
- **Resultado en capas:** el resumen y los botones de compartir van primero; después cada afirmación con su veredicto, su base y el «¿Por qué?»; el análisis completo y los datos técnicos siguen plegados.
- **Cabecera más compacta** en ordenador (idioma y accesibilidad en una fila, fondo opaco) y los bloques ya no quedan tapados por ella al desplazarse.

### Corregido
- Aparecía la palabra «null» bajo el número de afirmaciones analizadas.
- Si fallaba el análisis después de mostrar resultados parciales, el mensaje de error quedaba oculto.

## 2.9.0 — 2026-12-21

Decisión de modelo con datos: comparación de 3 modelos en 12 casos del banco (`eval/informe-modelos-2026-12-21.md`).

| Modelo | Admisibles | Graves | Tiempo medio | Neuronas por caso |
| --- | --- | --- | --- | --- |
| llama-3.1-8b-instruct-fp8-fast (actual) | 12/12 | 0 | 8 s | 31 |
| glm-4.7-flash | 11/12 | 0 | 15 s | 39 |
| gemma-4-26b-a4b-it | 12/12 | 0 | 24 s | 50 |

### Decisión
- **Se mantiene el modelo actual como principal:** igual acierto, el más rápido y el más barato. Cambiarlo ahora no mejoraría la calidad medida.
- **Se añade `gemma-4-26b-a4b-it` como reserva en Workers AI** (`AI_MODEL_FALLBACK`): si el modelo principal falla o Cloudflare lo retira, responde la reserva sin intervención; Mistral queda en tercer lugar si está configurado. `AI_MODEL_FALLBACK = "none"` la desactiva.

### Corregido
- **Estimación de coste:** lo medido (31–50 neuronas por caso) es entre 4 y 6 veces menos de lo supuesto en la auditoría (~190). La cuota gratuita da para unas 160–320 verificaciones al día, no 50. Actualizado el apartado J de la auditoría.

### Limitaciones
- 12 casos preparados por el equipo no bastan para distinguir modelos con el mismo acierto: la comparación definitiva saldrá del corpus de 300 casos.

## 2.8.1 — 2026-12-21

Segunda fase del plan hacia la V3: preparar el cambio a un modelo de IA vigente.

### Añadido
- **Compatibilidad con los modelos nuevos de Workers AI** (`glm-4.7-flash`, `gemma-4-26b-a4b-it` y otros): leen la respuesta en formato compatible con OpenAI (`choices[0].message.content`); antes solo se leía `response`, y con estos modelos la herramienta habría fallado. Se quita el razonamiento interno (`<think>`) si aparece, se da más margen de salida a los modelos que razonan y se pide que no muestren el razonamiento (si el modelo no lo admite, se repite sin esa opción).
- **Comparación de modelos** (`tests/eval-modelos.test.ts` y la acción de GitHub «Comparar modelos de IA»): ejecuta una muestra del banco de pruebas, un caso por categoría, con varios modelos y escribe `eval/informe-modelos.md` con acierto, errores graves, respuestas no válidas, tiempo y coste estimado en neuronas por caso.

### Comprobado
- La web no envía `X-Robots-Tag` (comprobado por el autor): el aviso de `noindex` de la auditoría venía de la herramienta de lectura, no de la web.
- Modelo actual: Cloudflare mantiene activas las variantes «-fast» y recomienda `glm-4.7-flash` como sustituto moderno (aviso del 08/05/2026). El modelo actual no cambia en esta versión.

## 2.8.0 — 2026-12-21

Primera fase del plan hacia la V3 («Base sólida»), según la auditoría integral del 21/12/2026.

### Añadido
- **Límite diario común a todas las instancias** (Durable Object con SQLite, plan gratuito): cuenta los análisis por persona con un resumen SHA-256 de la IP y un valor aleatorio que cambia cada día; la IP no se guarda y todo se borra al día siguiente. Tope global opcional para toda la herramienta (`GLOBAL_DAILY_LIMIT`, desactivado por defecto). Si el contador común falla, se usa el de memoria.
- **Métricas sin contenido** (Workers Analytics Engine, plan gratuito): ruta, código de respuesta, duración, tipo de error, modo, veredicto y número de afirmaciones o fuentes. Nunca textos, enlaces ni IP.
- **Veredicto con su base:** los resultados firmes («Bulo», «Falso», «Engañoso», «Verdadero»…) muestran la fuente que los sostiene, su fecha y un enlace («Desmentido por Maldita.es el 3 de diciembre de 2026»). Sin fuente enlazable, el resultado pasa a provisional. También en el informe.
- **Verificadores reconocidos** en «Calidad y cumplimiento», con fecha de revisión (21/12/2026) contra el registro del EFCSN; pendiente el de la IFCN.
- **Corpus de evaluación** (`eval/corpus/`): plantilla para 300 casos en lotes de 50, guía de etiquetado a ciegas por dos personas y `scripts/metricas-corpus.mjs` (kappa de Cohen, falsos «Bulo», abstención, veredictos firmes sin base).
- **CI:** escaneo de secretos (gitleaks) y auditoría de dependencias de producción (`npm audit`, gravedad alta).
- Caché compartida (Cache API) para respuestas de fuentes públicas; según Cloudflare, solo tiene efecto con dominio propio.

### Cambiado
- `zod` 3 → 4.6.7: corrige una vulnerabilidad de consumo de memoria (GHSA-mrhx-c7xc-m3w5). El riesgo en VerificaIA era bajo (listas acotadas y cuerpo máximo de 64 KB), pero `npm audit` la marcaba como alta.
- Límite por persona: 60 análisis al día mientras dura la evaluación por lotes (antes 30).
- El análisis del nivel de error (ELA) se presenta como **experimental** y se indica que no interviene en el resultado.

### Retirado
- **Clave propia de Mistral:** ya no se puede introducir ni guardar en el navegador; se borra cualquier clave guardada antes y el servidor ignora la cabecera `x-mistral-key`.

## 2.7.0 — 2026-12-21

### Añadido
- **Compartir en redes:** botones para WhatsApp, X, Telegram y Facebook (enlace con el resumen), Instagram (imagen vertical 1080×1350 para publicación o historia), imagen horizontal y copiar enlace. La imagen, el texto y la vista previa llevan el nombre de VerificaIA y de su autor, Nicolás Cendrero Ramos. El enlace compartido incluye la palabra del veredicto.
- **Interfaz en català, galego, euskara e inglés** (pantalla principal y veredicto; el análisis detallado sigue en castellano). Traducciones pendientes de revisión por hablantes nativos.
- **Señales de confianza** en cada resultado: quién está detrás, cuántas fuentes se consultaron y cuándo, enlaces al método, a la política de correcciones y a «Calidad y cumplimiento».
- **Espera visible:** barra de progreso con afirmaciones hechas y tiempo estimado.
- Páginas nuevas: **Calidad y cumplimiento** (accesibilidad, velocidad, fiabilidad y funcionamiento, seguridad, privacidad y cumplimiento) y **Estado del servicio**.
- `SECURITY.md` (aviso privado de vulnerabilidades y rotación de claves) y `docs/eipd-borrador.md` (borrador de evaluación de impacto).

### Cambiado
- Proyecto personal e independiente: el aviso legal indica expresamente que no es un proyecto de la Universidad de Extremadura ni de ninguna institución; todas las páginas lo recogen en el pie.
- Diseño: cabecera fija en pantallas grandes, títulos más grandes, tarjetas con relieve suave, foco visible reforzado e imagen de vista previa nueva.

## 2.6.0 — 2026-12-19

Auditoría correctiva a partir de los 15 resultados de la batería del 19/12/2026 (copiados sin modificar en `eval/regresion-2026-12-19/originales`).

### Causas encontradas y corregidas
- **Abstención excesiva (regla 12):** el Motor 2 solo tenía verificaciones previas para hechos generales; si GDELT fallaba, todo caía en «información insuficiente». Ahora el Motor 2 consulta también obras de referencia (Wikipedia) y literatura científica general (OpenAlex → Europe PMC) y la regla 12 solo se aplica cuando las fuentes adecuadas no pudieron consultarse.
- **Regla 15 nueva (`rules-2026.12-v5`):** un dato general establecido puede confirmarse o desmentirse, de forma provisional, si una obra de referencia o un artículo lo recoge expresamente con cita literal. No aplica a sucesos con fecha ni a temas sensibles. El respaldo que en 2.5 hacía el Motor 1 pasa al Motor 2: el sentido común orienta, no demuestra.
- **Contenido parecido (Jamaica):** en 2.4.0 la regla 10 se apoyaba en la verificación de OTRO vídeo (tiburones en una piscina). Una verificación solo es prueba directa si trata la misma afirmación (`same` o coincidencia determinista); las parecidas se muestran como contexto.
- **Incoherencia «coinciden» / «discrepan»:** `final.agreement` mezclaba el acuerdo interno de los jueces del Motor 2 con la relación entre motores. Ahora `final.agreement` es la relación entre motores (coincidencia, coincidencia parcial, desacuerdo, no evaluable) y su texto se genera de ese estado; el acuerdo de los jueces está en `final.judges_agreement`.
- **Validación de coherencia** (`src/core/consistency.ts`): ningún resultado «verdadero» o «falso» sin pruebas; si ocurre, se corrige al estado más prudente y se avisa.
- **Pertinencia y correspondencia** de cada evidencia (respalda, contradice, contexto, relacionada pero insuficiente, irrelevante; misma afirmación, afirmación parecida, contenido relacionado) y parte concreta de la afirmación a la que se refiere (`read-v4`).
- **Confianza cualitativa** con justificación (`confidence_basis`); el JSON exportado avisa de que los valores numéricos internos no son probabilidades.
- **Clasificación:** `extract-v4` reserva «no verificable» para afirmaciones a las que faltan datos esenciales; afirmaciones concretas como «las vacunas contienen microchips» son hechos investigables. `plaus-v4`: existencia de un fenómeno ≠ caso concreto; solo alternativas realistas.
- **Veredictos:** se añaden «No verificable», «Parcialmente cierto» y «Mayoritariamente cierto» (solo cuando un verificador publica ese matiz) y «Falso» por obras de referencia.
- **Salud:** la regla de promesas absolutas ya no depende de que el tema se haya detectado como sanitario.

### Pruebas
- `tests/regresion-bateria.test.ts`: reproduce sin red la lógica determinista sobre los 15 JSON (informe en `eval/regresion-2026-12-19/informe-regresion.md`).
- `eval/banco-pruebas.csv`: casos B23–B38 de la batería (incluido el caso 14, nuevo y sin resultado) para ejecutarlos con la IA real.

## 2.5.0 — 2026-12-19

Mejoras pedidas tras la batería de 16 pruebas del 19/12/2026 (informe en Claude Docs).

### Añadido
- **Veredicto en lenguaje claro** (`src/core/verdict.ts`): cada afirmación muestra una palabra en negrita (**Bulo**, **Falso**, **Engañoso**, **No verificado**, **Verdadero**, **En disputa**, **Opinión**, **Predicción**, **Humor**), una frase, un consejo y una escala visual. «No verificado» nunca se presenta como falso ni como desinformación.
- **Resumen** con las palabras del veredicto («Resultado: 1 Bulo · 1 No verificado») y aviso por voz al terminar.
- **Textos en otros idiomas** (`extract-v3`, `src/core/language.ts`): cita literal en su idioma y traducción al español.
- **Accesibilidad**: barra en todas las páginas para aumentar la letra y activar alto contraste (se recuerda en el navegador); el análisis detallado se pliega bajo «Ver el análisis completo» y lo esencial («¿Por qué?», fuentes clave, «Compruébalo tú») queda a la vista.
- **Conocimiento establecido** (caso 8 de la síntesis): un dato compatible que una obra de referencia recoge con cita literal se marca «Verdadero» provisional.

### Corregido (batería del 19/12)
- **Jamaica (caso 8):** se usa la conclusión publicada del verificador cuando trata de la misma afirmación (`src/core/factcheck-match.ts`), aunque la IA no copie una cita válida; prevalece sobre el segundo juez.
- **Búsqueda de verificaciones** con la frase, sus palabras clave en cualquier idioma y, si no hay nada, en inglés (casos 5, 6, 7 y 10).
- **Promesas absolutas de salud** («elimina el riesgo de cáncer») ya no pasan por «compatible» (caso 16).
- **Motor 1** (`plaus-v3`): delfines de río (especies) son compatibles; mitos conocidos (Gran Muralla, rayos); cuasisatélites frente a segunda Luna.
- **Relevancia:** se descartan artículos académicos y entradas de Wikipedia que no tratan del mismo asunto.
- **«Discrepan»** solo se usa con desacuerdo real; sin pruebas documentales se indica «sin pruebas documentales para comparar».
- **GDELT:** tiempo de espera de 15 s y motivo técnico del fallo visible en el análisis, para diagnosticar el error del 100 % de los casos.

## 2.4.1 — 2026-12-19

Correcciones tras la primera evaluación con la IA real (`eval/informe-banco.md`: 15/20 admisibles, 1 error grave).

### Corregido
- **Error grave B17:** «superó el 50 %» se comparaba como cifra exacta y se daba por falso. Ahora «superó», «más de», «por encima de», «menos de», «no llegó a»… se tratan como umbrales.
- **B05, B07, B18:** la extracción clasificaba hechos extraordinarios (alas, lluvia de peces, movimiento perpetuo) como «no comprobables» y no se analizaban. Ahora el Motor 1 los revisa y, si describen un hecho, se investigan como tal; además, el prompt de extracción (`extract-v2`) lo indica expresamente.
- **B13:** el prompt de extracción indica que las afirmaciones sobre efectos en la salud o la naturaleza no son opiniones.
- **B22:** el Motor 1 ya no juzga cifras estadísticas concretas (las decide la verificación documental) y «lógicamente imposible» exige una contradicción concreta.

## 2.4.0 — 2026-12-19

### Añadido
- **Doble motor independiente + síntesis.** Motor 1 · Sentido común y razonamiento científico (prompt `plaus-v2`, seis categorías con explicación, contradicciones, excepciones, explicaciones alternativas y limitaciones; reglas lógicas deterministas en `src/core/logic.ts`). Motor 2 · Verificación documental (reglas + juez IA, sin influencia del Motor 1). Motor 3 · Conclusión conjunta (`src/core/engines.ts`) con los siete casos del diseño y abstención.
- **Tres paneles** visibles en cada afirmación (Sentido común, Verificación documental, Conclusión conjunta) con icono, resultado, indicadores de información disponible y pendiente, y explicación desplegable.
- **Nuevas fuentes gratuitas sin clave:** GDELT (prensa mundial, solo titulares; un artículo por medio) y Wikipedia en español (contexto).
- **Independencia de fuentes:** las evidencias del mismo sitio o con titulares casi idénticos cuentan como un único origen. Regla 14: dos medios independientes permiten solo una confirmación provisional.
- **Evidencias:** tipo (directa, indirecta, contexto, no comprobada) y calidad separada de la fiabilidad de la fuente; **tabla de trazabilidad**.
- **Titulares:** comprobación titular-cuerpo (prompt `headline-v1`) y detección de recursos sensacionalistas.
- **Contexto temporal:** fecha del acontecimiento, publicación, actualización, periodo de los datos y vigencia actual; no se desmiente una afirmación histórica con datos posteriores.
- **«Aprende a detectar este bulo»** en cada afirmación (`src/core/learn.ts`).
- **Transparencia:** estado de cada servicio (con resultados, sin resultados, no ejecutada, error, límite) en la web y en el informe.
- **Banco de pruebas** `eval/banco-pruebas.csv` (14 categorías + los tres ejemplos obligatorios) y `tests/eval-banco.test.ts` para ejecutarlo con la IA real desde GitHub Actions.

### Cambiado
- La regla 13 (refutación científica) pasa a la síntesis conjunta; el juez IA documental ya no recibe el principio científico (`read-v3`, `rules-2026.12-v4`).
- Las expresiones regulares de técnicas reconocen palabras con tilde («última hora», «votó»).

## 2.3.0 — 2026-12-19

### Añadido
- **Europe PMC como reserva académica gratuita** (sin clave): se consulta si OpenAlex falla (p. ej. cupo diario agotado) o no devuelve trabajos con resumen. Ninguna de las dos genera costes.
- **Google Fact Check Explorer**: enlace directo a la búsqueda de cada afirmación y en el análisis de imágenes (la API Claim Search ya consultaba sus mismos datos).
- **Informe de verificación** (`/informe`): resultado en lenguaje claro, qué hacer, nivel de certeza justificado, evidencias con enlaces, contradicciones, limitaciones, fuentes y método; imprimible, PDF y descarga HTML. Se genera en el navegador desde el historial.
- **Procedencia de imágenes** (en el dispositivo, sin subirlas): EXIF, XMP, IPTC «Digital Source Type», credenciales C2PA, marcas de generadores de IA, miniatura interna y análisis del nivel de error (ELA). Sin reconocimiento facial.
- **Sección Aprende**: técnicas de desinformación, actividades interactivas, guías de pensamiento crítico y materiales para docentes y estudiantes (secuencias didácticas, rúbrica y fichas imprimibles), con referencias verificadas.

## 2.2.0 — 2026-12-18

### Añadido
- **Sentido común y ciencia** (prompt `plaus-v1`): la IA evalúa si cada afirmación de hecho choca con conocimiento científico básico (imposible, muy improbable, plausible, sátira, no aplicable).
- **Búsqueda académica multidisciplinar en OpenAlex** (`src/connectors/openalex.ts`) para respaldar el principio científico; se exige cita literal del resumen y se descartan trabajos sin resumen, retractados o de revistas posiblemente secuestradas.
- **Regla 13** (`rules-2026.12-v3`): solo da «falso» si es imposible, con confianza ≥ 0,85, con al menos un artículo fiable que respalde el principio con cita comprobada y sin fuentes sólidas a favor. El juez IA recibe el principio respaldado (prompt `judge-v3`).
- Recuadro «Sentido común y ciencia» en cada afirmación, con las citas y enlaces a los artículos.
- Diagnóstico de servicios incluye OpenAlex; `academic_configured` en `/health`.

## 2.1.0 — 2026-12-18

### Cambiado
- **IA gratuita con Cloudflare Workers AI** (binding `[ai]`, modelo Llama 3.1 8B por defecto, configurable). Mistral dejó de ofrecer uso gratuito de la API (respondía 402); queda como respaldo si hay clave con saldo, y para quien use su propia clave.
- Si se agota la cuota diaria de IA, el análisis continúa sin IA y lo indica con un código (antes devolvía error 503).
- La evaluación con casos reales usa Workers AI por su API REST (`CF_ACCOUNT_ID`, `CF_API_TOKEN`).
- Privacidad y método actualizados: Cloudflare como proveedor de IA.
- Pruebas de extremo a extremo y `npm run dev:local` sin el binding de IA (en local exige sesión remota).

## 2.0.0 — 2026-12-18

### Producto y diseño
- Titular del resultado en una frase clara y guía «Cómo leer este resultado» con los 11 estados.
- Modo **Lectura fácil** (frases cortas por afirmación), recordado en el navegador.
- Resultados **por partes**: las tarjetas aparecen al extraer y se completan según termina cada comprobación (2 en paralelo); no se cierran los detalles abiertos ni se pierde el foco.
- **Compartir resultado**: enlace con un resumen codificado en la propia URL (no se guarda nada en el servidor) y tarjeta-imagen 1200×630; página `resultado.html` que valida el contenido antes de mostrarlo.
- **Compartir desde otras apps** (Web Share Target): con la web instalada en el móvil, «Compartir → VerificaIA» pega el texto o el enlace.
- Enlaces de **búsqueda inversa de imágenes** (Google Lens, TinEye, Bing).
- Aviso visible de uso de IA y **política de correcciones** con registro público.

### Verificación
- Nuevas series oficiales comprobadas en la API de Eurostat: precio de la vivienda (prc_hpi_a) y población extranjera (migr_pop1ctz).
- Conjunto de **casos reales** (`eval/casos-reales.csv`) y evaluación con la IA real (`npm run eval:real`, workflow manual) con métricas de acierto, errores graves y abstención.

### Fiabilidad, seguridad y rendimiento
- Caché en memoria de respuestas de fuentes públicas (6 h; verificaciones 1 h). Nunca guarda textos de las personas.
- Reintento con espera ante el límite por segundo de Mistral (429).
- Límite por IP también en `/claims/assess` (60/min) y límites más holgados para redes compartidas (análisis 15/min y 30/día).
- Diagnóstico de servicios protegido con `DIAG_TOKEN`; vigilancia diaria automática en GitHub Actions.
- Lectura del cuerpo de las peticiones con tope de 64 KB aunque no se declare el tamaño.

## 1.2.2 — 2026-12-18

### Corregido
- La IA real dejaba de usarse y aparecía «separador automático por frases». Ahora se entienden las respuestas de Mistral aunque lleguen como lista de fragmentos (razonamiento + texto), dentro de un bloque de código, con texto alrededor, como lista sin envoltorio o con nombres de campo en español. Límite de respuesta ampliado a 4.000 tokens.

### Añadido
- Autodiagnóstico de la IA: `/api/v1/health?check=llm` hace una prueba mínima con una frase fija (sin datos de nadie) e indica si la extracción y el juez funcionan y, si no, por qué.
- Si la IA falla, el aviso muestra un código (p. ej., `bad_output`) y el registro anota la etapa y los campos afectados, sin contenido.

## 1.2.1 — 2026-12-18

### Corregido
- «Error interno» al analizar en modo real: si la IA falla (clave rechazada, respuesta con formato inesperado), las afirmaciones se separan por frases y el análisis continúa con un aviso. Cuota agotada → mensaje «saturado, reintenta en un minuto».
- Las respuestas de Mistral se aceptan aunque traigan pequeñas desviaciones (números como texto, tipos en español, textos largos).
- Mensajes de error claros con código de referencia; el registro anota el tipo de fallo (sin contenido).

### Añadido
- Diagnóstico para la persona responsable: `/api/v1/health?check=services` comprueba si las claves de Mistral y Google funcionan (solo códigos de estado, sin gastar tokens).
- Turnstile: las dos claves se guardan como Secret en el panel (ya no en `wrangler.toml`), solo se exige si están las dos, modo «solo si hace falta interacción» y mensajes si el widget no carga.
- `REPORT_URL` apunta a las incidencias del repositorio; enlace al código en el aviso legal.

## 1.2.0 — 2026-12-17

### Diseño
- Identidad visual: logotipo, color propio (#0f5f73) con contraste AA en modo claro y oscuro.
- Selector de entrada como pestañas con icono (siguen siendo botones de opción accesibles).
- Botones «Prueba un ejemplo» (dato del paro, bulo de salud, opinión).
- Al analizar, el formulario se pliega y el resultado aparece arriba con contadores por tipo (icono + texto) y el botón «Analizar otro texto».
- Lenguaje claro: «Dos comprobaciones independientes llegan a la misma conclusión · seguridad media» con explicación desplegable (ⓘ).
- Acciones del resultado en cuadrícula en el móvil; historial en tarjetas con fecha, número de afirmaciones y resultados.
- Concordancia singular/plural en resúmenes e historial.

### Desarrollo web
- Vista previa al compartir (Open Graph y X), icono de pestaña, `manifest.webmanifest` e iconos: se puede instalar como app.
- pdf.js y Tesseract.js (y el idioma español) alojados en `public/vendor/`: ya no se usa jsDelivr; CSP más estricta.
- Límite de ráfagas por IP con el binding de Cloudflare `RATE_LIMITER` (6 por minuto, aproximado), además del límite diario y Turnstile.
- Registros de errores (Workers Logs) sin textos ni cabeceras: solo ruta, estado y duración.
- Caché: bibliotecas inmutables 1 año; HTML, CSS y JS siempre revalidados y con número de versión.
- SEO: `robots.txt`, `sitemap.xml`, enlace canónico, datos estructurados y página 404 propia.
- Pruebas de extremo a extremo con Playwright (ordenador y móvil, accesibilidad con axe) en GitHub Actions.
- `MODE = "live"` por defecto en `wrangler.toml`.

## 1.1.0 — 2026-12-11

### Añadido
- **Fuentes dudosas.** Cada fuente se clasifica como «fiable» o «dudosa» con reglas fijas (`src/core/reliability.ts`): verificador no reconocido, sin fecha o sin conclusión; artículo retractado o de poco peso (caso aislado, carta, editorial, preprint); dirección sin https. Una fuente dudosa se etiqueta, nunca cuenta como prueba sólida y no respalda el veredicto de la IA. Si el resultado no es firme, se muestra «fuente dudosa» en lugar de «provisional».
- **Búsqueda en el historial** por palabra, fuente, resultado o fecha (sin distinguir tildes), con contador accesible.

### Cambiado
- Historial limitado a los 100 análisis más recientes en cada navegador; los más antiguos se borran solos. Borrar todo pide confirmación.
- Política de reglas `rules-2026.12-v2`; pipeline 1.1.0.
- Texto «Provisional: las verificaciones no coinciden del todo» → «Las verificaciones no coinciden del todo».

## 1.0.0 — 11/12/2026

### Añadido
- **PDF en el navegador** (pdf.js 4.10.38): texto por página, metadatos (título, autoría, fechas)
  presentados como indicio, sin ejecutar contenido activo; límites de 20 MB y 100 páginas; OCR
  de las primeras 5 páginas si el PDF está escaneado. El archivo no sale del dispositivo.
- **Salud con PubMed**: búsqueda en inglés generada por la IA; solo metaanálisis, revisiones
  sistemáticas, ensayos controlados y guías cuentan como evidencia sólida; los artículos
  retractados se muestran y se excluyen.
- **Temas sensibles** (salud, elecciones, derecho): resultado siempre provisional y aviso con
  la fuente oficial que conviene consultar.
- **Cloudflare Turnstile** opcional contra bots y endpoint `GET /api/v1/config`.
- **Reporte de errores** con enlace configurable (`REPORT_URL`).
- **Páginas legales**: política de privacidad, aviso legal (LSSI y aviso de IA) y declaración de
  accesibilidad, como plantillas con los datos del titular por completar.
- **DESPLEGAR.md**: guía de publicación paso a paso.
- Versiones fijas de Tesseract.js (5.1.1) y pdf.js (4.10.38), comprobadas en el registro npm.


## 0.2.0 — 10/12/2026

### Corregido
- **Error de método: nivel frente a variación.** En la 0.1, «el paro bajó un 5 %» se comparaba
  con la tasa de paro (p. ej., 10,5 %) y podía salir como falsa. Ahora se distingue:
  nivel («bajó **al** 10 %»), variación («bajó **un** 2 %», «2 puntos»), tendencia («ha bajado»)
  y proporción («se duplicó»). Una variación en «%» sobre una tasa se calcula en puntos y en
  porcentaje relativo; si las dos lecturas no coinciden, se pide revisión humana.
- Las expresiones regulares no reconocían palabras con tilde («bajó», «subió», «millón») por el
  comportamiento ASCII de `\b` en JavaScript. Ahora se usan límites de palabra Unicode.
- Una palabra suelta («población») sin cifra ni tendencia ya no activa una serie estadística.

### Añadido
- **Tendencias y periodos de comparación:** «entre 2023 y 2025», «desde 2023», «respecto a 2023».
- **Seis series nuevas de Eurostat**, comprobadas en la API oficial: deuda pública y déficit
  (% del PIB; el déficit se muestra en positivo), abandono temprano de la educación,
  población de 25–34 años con estudios superiores y tasa de riesgo de pobreza.
- **Análisis de enlaces** (`POST /api/v1/articles/fetch`): validación anti-SSRF en cada
  redirección (máx. 3), bloqueo de IP literales y nombres internos, respeto de robots.txt,
  límites de 1 MB y 10 s, sin eludir muros de pago. Extrae texto, medio, autoría, fecha de
  publicación y de actualización y URL canónica; la fecha de publicación rellena la fecha de
  referencia del análisis.
- **Evolución del dato** en la interfaz: tabla accesible con los últimos periodos oficiales.
- Notas metodológicas por serie (p. ej., paro de la EPA frente a paro registrado).
- 47 pruebas nuevas (102 en total), incluidas 14 cargas de SSRF y 6 casos nuevos en el banco
  de evaluación.

## 0.1.0 — 10/12/2026
Primera versión funcional: texto y capturas, verificaciones previas, Eurostat e INE,
doble verificación reglas + IA, interfaz accesible e historial local.
