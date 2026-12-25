# Política de seguridad de VerificaIA

## Cómo avisar de una vulnerabilidad

Escribe **de forma privada** a nicera@unex.es (asunto: «Seguridad VerificaIA») antes de publicar nada. Indica qué has encontrado, cómo reproducirlo y su posible impacto. No hagas pruebas que afecten a otras personas usuarias, que saturen el servicio ni que accedan a datos de terceros.

Respuesta: acuse en un máximo de 7 días y, si se confirma, corrección prioritaria. Se reconocerá tu aviso en el registro de cambios si lo deseas.

## Medidas aplicadas

- Claves de servicios externos solo en los secretos de Cloudflare (nunca en el repositorio ni en la web).
- Turnstile, límites por IP y límites de tamaño de entrada.
- Política de seguridad de contenidos estricta (`public/_headers`).
- El contenido externo se trata como datos, nunca como instrucciones para la IA.
- Dependabot activo para dependencias y acciones de GitHub.

## Rotación de claves (cada 6 meses o ante cualquier sospecha)

1. Crea una clave nueva en el proveedor (Google Cloud, Mistral, OpenAlex, Cloudflare Turnstile).
2. Sustitúyela en Cloudflare → Workers → verificaia → Settings → Variables and Secrets.
3. Comprueba `/estado` y el flujo «Vigilancia diaria».
4. Revoca la clave antigua en el proveedor.
5. Anota la fecha (sin la clave) en este archivo.

| Fecha | Claves rotadas |
| --- | --- |
| — | Pendiente de la primera rotación |
