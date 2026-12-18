# Cómo publicar VerificaIA

Guía paso a paso, sin necesidad de saber programar. Tiempo estimado: **1–2 horas** la primera vez.
Coste: **0 €** con los planes gratuitos (ver «Costes» al final).

## Dónde se puede publicar

| Opción | Para qué | Coste | Recomendación |
| --- | --- | --- | --- |
| **Cloudflare Workers** | Alojar la web y la API (el código está hecho para esto) | Gratis hasta 100.000 peticiones/día | **Recomendada** |
| **GitHub** (repositorio público) | Publicar el código abierto y desplegar automáticamente | Gratis | **Recomendada** |
| **Zenodo** (enlazado a GitHub) | DOI citable para cada versión del software | Gratis | Recomendada si se va a citar en publicaciones académicas |
| Dominio propio (`.es`, `.org`) o subdominio institucional | Dirección fácil de recordar | Bajo coste anual, o gratis si lo da una institución | Opcional |
| Netlify Drop | — | — | **No sirve**: solo publica páginas estáticas y VerificaIA necesita su API |

Si la herramienta la publica una **universidad u otra entidad pública**, esa entidad será la titular:
las páginas de aviso legal, privacidad y accesibilidad deben llevar sus datos, y la declaración de
accesibilidad es obligatoria (Real Decreto 1112/2018). Conviene hablar antes con su servicio de
informática y con su delegado de protección de datos.

## Paso 1. Crear las cuentas (todas gratuitas)

1. **Cloudflare**: https://dash.cloudflare.com/sign-up
2. **GitHub**: https://github.com/signup
3. **Mistral** (inteligencia artificial): https://console.mistral.ai
   - Crea una clave de API.
   - **Importante:** en la configuración de privacidad de la organización, desactiva el uso de
     tus datos para entrenar modelos. Comprueba que tu plan lo permite antes de publicar.
4. **Google Cloud** (verificaciones previas): https://console.cloud.google.com
   - Crea un proyecto → «APIs y servicios» → activa **Fact Check Tools API** → «Credenciales» →
     crea una **clave de API** y restríngela a esa API.
5. Opcional, **NCBI** (PubMed, para más velocidad): https://www.ncbi.nlm.nih.gov/account/
   → configuración → «API Key Management».

## Paso 2. Instalar Node.js en tu ordenador

Descarga la versión LTS de https://nodejs.org e instálala. Después, abre la terminal
(en Windows, «Símbolo del sistema» o «PowerShell») en la carpeta de VerificaIA y ejecuta:

```bash
npm install
npm run check
```

Debe terminar con todas las pruebas superadas.

## Paso 3. Probar en tu ordenador

```bash
npm run dev
```

Abre http://localhost:8787. Verás el cartel de **modo demostración**. Para probar con la IA real,
copia `.dev.vars.example` como `.dev.vars`, pon tus claves y vuelve a ejecutar `npm run dev`.

## Paso 4. Rellenar los datos legales

Antes de abrirla al público, edita estos tres archivos de la carpeta `public/` y sustituye todo lo
que aparece entre corchetes y resaltado (por ejemplo, `[NOMBRE O ENTIDAD TITULAR]`):

- `privacidad.html`
- `aviso-legal.html`
- `accesibilidad.html`

Puedes buscarlos con el texto `class="placeholder"`. Pide revisión a quien gestione la
protección de datos en tu organización.

## Paso 5. Publicar en Cloudflare

```bash
npx wrangler login
npx wrangler secret put MISTRAL_API_KEY
npx wrangler secret put FACTCHECK_API_KEY
npx wrangler secret put NCBI_API_KEY          # opcional
```

En `wrangler.toml` cambia `MODE = "demo"` por `MODE = "live"` y rellena `CONTACT_EMAIL` y,
si tienes, `REPORT_URL`. Después:

```bash
npm run deploy
```

La herramienta quedará en `https://verificaia.<tu-subdominio>.workers.dev`.

## Paso 6. Protección frente a abusos (muy recomendable)

1. **Turnstile** (anti-bots, gratuito): en el panel de Cloudflare → Turnstile → «Add widget»
   con el dominio de tu herramienta. Guarda las dos claves como **Secret** en el panel del Worker
   (Settings → Variables and Secrets): `TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY`.
2. **Límite global**: en el panel de Cloudflare, crea una regla de *rate limiting* para
   `/api/v1/claims/extract` (por ejemplo, 10 peticiones por IP al día). El límite del propio
   código es aproximado.

Vuelve a ejecutar `npm run deploy`.

## Paso 7. Publicar el código en GitHub (y despliegue automático)

1. Crea un repositorio **público** llamado `verificaia` y sube la carpeta (sin `node_modules`).
2. En el repositorio → *Settings → Secrets and variables → Actions*, añade
   `CLOUDFLARE_API_TOKEN` (créalo en Cloudflare con la plantilla «Edit Cloudflare Workers») y
   `CLOUDFLARE_ACCOUNT_ID`.
3. A partir de ahí, cada cambio aprobado en la rama `main` se prueba y se publica solo.
4. Pon el enlace del repositorio en `public/aviso-legal.html`.

**DOI con Zenodo:** entra en https://zenodo.org con tu cuenta de GitHub, activa el repositorio
y publica una *release* (por ejemplo, `v1.0.0`) en GitHub: Zenodo le asignará un DOI citable.

## Paso 8. Comprobaciones antes de anunciarla

- [ ] Abre la web en el móvil y en el ordenador; analiza un texto, un enlace, un PDF y una captura.
- [ ] Comprueba que el OCR y el lector de PDF cargan (si fallan, revisa `public/_headers`).
- [ ] Comprueba que el cartel de «modo demostración» ya no aparece.
- [ ] Prueba con un lector de pantalla (NVDA en Windows, VoiceOver en Mac o iPhone).
- [ ] Haz 3–5 búsquedas de bulos conocidos para comprobar que aparecen verificaciones previas.
- [ ] Pide a 5–8 personas que la usen y anota qué no entienden.

## Costes

Con un uso de hasta unos 200 análisis al día, todo cabe en planes gratuitos. Si se queda corto:

- Cloudflare Workers de pago: 5 USD/mes.
- Mistral: pago por uso si se supera el plan gratuito.
- Las personas usuarias también pueden usar su propia clave de Mistral desde la herramienta.
