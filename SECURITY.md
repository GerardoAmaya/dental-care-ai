# Seguridad

La seguridad es el diferenciador de este proyecto: cada categoría tiene un
control en el código y un test que corre en CI. Esta tabla se llena fase por
fase; una fila sin test no cuenta como cubierta.

Base: OWASP Top 10 (2025), OWASP API Security Top 10 (2023) y el checklist de
ciberseguridad GOES donde aplique.

Para reportar una vulnerabilidad, abrir un aviso privado (GitHub Security
Advisories) en vez de un issue público.

**Estados.** _Cubierto_: control en el código y test en verde. _Parcial_: falta
una parte, dicha en la fila. _Pendiente_: llega en la fase indicada. Todos
corren en GitHub Actions en cada push y PR (`.github/workflows/ci.yml`).

Tests: `apps/api/test/auth.e2e-spec.ts` (auth), `apps/api/test/bola.e2e-spec.ts`
(aislamiento), `apps/api/test/clinical.e2e-spec.ts` (odontograma, precios y presupuesto), `apps/api/test/share.e2e-spec.ts` (link del paciente), `apps/api/test/app.spec.ts` (cabeceras y errores) y
`apps/web/e2e/session.spec.ts` (flujo en el navegador, celular y escritorio).

## OWASP API Security Top 10 (2023)

| Categoría                                            | Control                                                                                                                                                                                                                           | Test                                                                                                                                                   | Estado                                      |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| API1 Broken Object Level Authorization               | RLS con `FORCE` por clínica, filtro explícito en la API, 404 igual para ajeno e inexistente (ADR 0003)                                                                                                                            | bola: cada clínica ve lo suyo; id ajeno da 404; en la base con el rol de la API, sin contexto 0 filas y sin escritura cruzada                          | Cubierto                                    |
| API2 Broken Authentication                           | argon2id, access JWT de 15 min, refresh opaco rotativo con detección de reuso y rotación atómica en SQL (ADR 0005)                                                                                                                | auth: reuso revoca la familia, refrescos simultáneos, logout, JWT alterado y `alg: none`                                                               | Cubierto                                    |
| API3 Broken Object Property Level Authorization      | Respuestas con `select` explícito y esquemas Zod de salida                                                                                                                                                                        | auth: la sesión no expone hash ni contraseña                                                                                                           | Parcial: crece con cada endpoint            |
| API4 Unrestricted Resource Consumption               | Límite por IP y correo en login, por IP en demo y refresh, tope de cuerpo de 100 kB; dictado: audio de 1 MB, texto de 2000 caracteres, 30 llamadas al modelo por persona cada 10 min y 300 por clínica al día                     | auth: sexto intento da 429 con `Retry-After`; app: 413; rate-limit: dos instancias comparten el cupo del login                                         | Cubierto                                    |
| API5 Broken Function Level Authorization             | Guard global que deniega por defecto (`@Public()` explícito) y `@Roles()`; precios solo para el dueño                                                                                                                             | bola: sin sesión 401; clinical: dentista y asistente reciben 403 al cambiar precios                                                                    | Cubierto                                    |
| API6 Unrestricted Access to Sensitive Business Flows | Link del paciente: token de 256 bits guardado como hash, vence en 7 días, revocable; 5 fechas de nacimiento equivocadas bloquean el link 15 minutos; límite por IP; sesión del paciente con audiencia propia y vida de 30 minutos | share: enumeración, bloqueo por fuerza bruta, vencido, revocado, la sesión de clínica no abre la del paciente                                          | Parcial: idempotencia del pago en la fase 4 |
| API7 Server Side Request Forgery                     | La API no hace fetch a URLs del usuario                                                                                                                                                                                           | Revisión estática                                                                                                                                      | Pendiente                                   |
| API8 Security Misconfiguration                       | API: Helmet (CSP `none`, HSTS, sin marcos), CORS solo a la web, sin `X-Powered-By`. Web: CSP de mismo origen, COOP, HSTS                                                                                                          | app: cabeceras y CORS; e2e web: CSP en cada página                                                                                                     | Cubierto                                    |
| API9 Improper Inventory Management                   | Rutas versionadas (`/v1`), 404 en JSON fuera de ellas; inventario en `src/openapi/registry.ts` publicado como OpenAPI 3.1 en `/v1/openapi.json`, con acceso y roles de cada ruta                                                  | app: rutas desconocidas dan 404; openapi: cada ruta declarada en los controladores está en el inventario y viceversa                                   | Cubierto                                    |
| API10 Unsafe Consumption of APIs                     | Salida estructurada de Claude validada otra vez con Zod contra el catálogo FDI; lo inválido no se propone; la IA nunca escribe, el doctor confirma; webhooks de Stripe con firma                                                  | dictation y model-output.spec: pieza fuera de catálogo y superficie inválida no se proponen; el dictado no guarda nada; webhook sin firma en la fase 4 | Parcial: webhooks en la fase 4              |

## OWASP Top 10 (2025)

| Categoría                                 | Control                                                                                                                                                                           | Test                                                                                                                                  | Estado                                         |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| A01 Broken Access Control                 | RLS, guard global, revisión de `Origin` y `Sec-Fetch-Site` en peticiones que cambian datos, cookies `SameSite=Strict`                                                             | bola; auth: CSRF desde otro origen da 403                                                                                             | Cubierto                                       |
| A02 Security Misconfiguration             | Cabeceras de seguridad en API y web, errores genéricos, rol de base sin privilegios de dueño                                                                                      | app; e2e web; bola: el rol de la API no lee contraseñas ni tokens                                                                     | Cubierto                                       |
| A03 Software Supply Chain Failures        | Lockfile congelado en CI, scripts de instalación limitados (`allowBuilds`), overrides de parches, excepciones de audit por aviso y con vencimiento (ADR 0021), Dependabot semanal | CI: `pnpm audit --audit-level=moderate` falla el build                                                                                | Cubierto                                       |
| A04 Cryptographic Failures                | Refresh token guardado como SHA-256, argon2id, JWT HS256 con secreto de 32+ caracteres validado al arrancar                                                                       | auth: cookies HttpOnly; env: secreto corto rechazado sin mostrarlo                                                                    | Cubierto                                       |
| A05 Injection                             | Prisma parametrizado, Zod en cada entrada, ids validados como UUID                                                                                                                | bola: inyección en el id da 404 sin detalles                                                                                          | Cubierto                                       |
| A06 Insecure Design                       | La IA propone y el doctor confirma; hallazgos como eventos inmutables (permisos y trigger, ADR 0012); llaves compuestas con `clinic_id`; expedientes sin DELETE                   | bola y clinical: UPDATE y DELETE de eventos denegados al rol de la API y al dueño; visita de otra clínica rechazada por llave foránea | Cubierto                                       |
| A07 Authentication Failures               | ADR 0005; mismo 401 y mismo tiempo para correo inexistente y contraseña equivocada; la cuenta demo no acepta contraseña                                                           | auth                                                                                                                                  | Cubierto                                       |
| A08 Software or Data Integrity Failures   | Sin scripts ni CDNs de terceros; CSP de mismo origen (`script-src` con `unsafe-inline` por Next, ver nota); Meshopt sin decodificador externo (ADR 0006)                          | e2e web: CSP presente con `connect-src` y `frame-ancestors`                                                                           | Cubierto                                       |
| A09 Logging and Alerting Failures         | AuditLog de login, demo, lectura de expediente y reuso de refresh; solo INSERT y SELECT                                                                                           | bola: abrir un expediente deja registro; UPDATE y DELETE denegados                                                                    | Parcial: OpenTelemetry y Sentry en el bloque 6 |
| A10 Mishandling of Exceptional Conditions | Filtro global de errores, RLS falla cerrado sin contexto                                                                                                                          | app: errores sin detalles internos; bola: sin contexto 0 filas                                                                        | Cubierto                                       |

## Pentest del 29 de noviembre de 2026

Caja negra contra la web y la API en local (proxy, redirecciones, divulgación,
métodos, CORS, bypass de middleware) y revisión de caja blanca independiente
del código de autenticación, RLS, el proxy y el CI.

| ID   | Severidad | Hallazgo                                                                                                                                                                                     | Estado                                                                                                                                                                                                        | Prueba                                                    |
| ---- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| P-01 | Media     | La demo quedaba activa por defecto también en producción: si se desplegaba sin la variable, cualquiera tenía una sesión de dentista                                                          | Corregido: en producción la demo está apagada salvo `DEMO_ENABLED=true` explícito (Terraform lo pone)                                                                                                         | env.spec: la demo falla cerrado                           |
| P-02 | Media     | Con 10 000 llaves vivas en el mapa del límite de peticiones, toda llave nueva recibía 429: correos inventados bloqueaban el login de todos                                                   | Corregido: se descartan las llaves más viejas en vez de fallar cerrado                                                                                                                                        | rate-limit.spec: mapa lleno                               |
| P-03 | Media     | Cambiar de correo en cada intento evadía el límite de login: cada intento cuesta un argon2 de 19 MiB (DoS de memoria y CPU)                                                                  | Corregido: tope adicional de 30 intentos por minuto por IP                                                                                                                                                    | proxy-ip.e2e-spec; rate-limit.spec                        |
| P-04 | Media     | Detrás del proxy de la web, la API veía a todos los visitantes con la IP de la web (un usuario podía bloquear el login de otro) o, con `trust proxy`, aceptaba `X-Forwarded-For` falsificado | Corregido: la web manda la IP del balanceador de Cloud Run en `x-client-ip` con una llave compartida; la API solo la cree con esa llave, y las cabeceras del cliente con esos nombres se descartan (ADR 0011) | proxy-ip.e2e-spec; client-ip.spec                         |
| P-05 | Media     | La contraseña por defecto de la semilla está en el repositorio: sembrar Neon con ella dejaba cuentas de dueño con contraseña pública                                                         | Corregido: fuera de localhost la semilla exige `SEED_USER_PASSWORD` de 16 caracteres o más                                                                                                                    | Manual: la semilla rechaza una URL de Neon sin contraseña |
| P-06 | Baja      | Cerrar sesión revoca el refresh token pero el access token sigue valiendo hasta 15 minutos                                                                                                   | Aceptado: es el costo de un JWT corto sin lista de revocación; las cookies se borran en el navegador                                                                                                          | auth: logout revoca el refresh                            |
| P-07 | Info      | `/health` sin sesión muestra el commit desplegado y el tiempo encendido                                                                                                                      | Aceptado: el código es público; ayuda a verificar despliegues                                                                                                                                                 |                                                           |
| P-08 | Info      | `TRACE` a la web responde 500 (Next rechaza el método); no hace eco ni filtra datos                                                                                                          | Aceptado: se bloquea en el borde si llega a molestar en Sentry                                                                                                                                                |                                                           |
| P-09 | Info      | La revisión de origen deja pasar peticiones sin `Origin` ni `Sec-Fetch-Site`                                                                                                                 | Aceptado: solo clientes que no son navegador; las cookies `SameSite=Strict` cubren el CSRF real                                                                                                               | auth: CSRF desde otro origen da 403                       |

Revisado sin hallazgos: funciones `SECURITY DEFINER` con `search_path` fijo y
argumentos acotados; `app.clinic_id` fijado con parámetro desde el JWT
verificado (sin inyección de GUC); rotación atómica del refresh token; login
de tiempo constante; normalización de rutas en el proxy (sin SSRF ni
redirecciones abiertas); sin source maps, `.env` ni `.git` expuestos; el CI
solo imprime nombres de archivo y usa credenciales desechables.

## Revisión del 30 de noviembre de 2026 (fases 3 a 5)

Revisión independiente del código del dictado, las etapas con firma y pago, y
el panel. Sin hallazgos críticos; autorización, RLS, CSRF y el webhook se
encontraron sólidos. Lo encontrado y cómo quedó:

| Severidad | Hallazgo                                                                                                        | Corrección y prueba                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Alta      | Un PNG de 8 KB que declara 8000×8000 píxeles usaba 600 MB al armar el PDF de la firma (denegación de servicio)  | Se leen las dimensiones de la cabecera antes de decodificar (máximo 2400×1200). plan e2e y consent-pdf.spec: la bomba da 400       |
| Media     | Si cerrar el intento de pago anterior en Stripe fallaba, igual se marcaba vencido: dos páginas de pago abiertas | Antes de cerrarlo se consulta a Stripe: si ya se pagó se aplica; si no se confirma el cierre, 409                                  |
| Baja      | La vista del plan del paciente consultaba Stripe en cada carga, sin límite                                      | Solo al volver de pagar (`?pago=ok`) y con límite de 60 por minuto por IP                                                          |
| Baja      | Una sola cuenta podía agotar la cuota diaria de IA de la clínica; la voz a texto no tenía cuota                 | Cuota diaria por persona (100) además de la de clínica (300), cobrada después de validar al paciente; la misma para Speech-to-Text |
| Baja      | Un nombre fuera de Latin-1 hacía fallar la firma y dejaba un fragmento del nombre en el log                     | El texto del PDF se lleva a WinAnsi (sin tildes que la fuente no tiene, "?" para lo demás). plan e2e: firma "Nguyễn Thị Ánh"       |
| Baja      | El tope de la firma (150 kB) no cabía en el cuerpo JSON (100 kB)                                                | Tope de 60 kB; el navegador exporta a menor resolución si se pasa                                                                  |
| Baja      | El parser de audio leía hasta 1 MB en cualquier ruta, antes de autenticar                                       | Solo en `/v1/dictation/transcribe`                                                                                                 |

## Pendientes conocidos

- **Límite de peticiones compartido (resuelto el 1 de diciembre de 2026).** En
  producción los contadores viven en PostgreSQL (`rate_limit_hit`) y los
  comparten todas las instancias de Cloud Run; la API solo llama
  `app_limits.hit()` (SECURITY DEFINER), la tabla tiene RLS forzado sin
  políticas y las llaves son SHA-256. Si la base no responde, el límite sigue
  en memoria por instancia en vez de bloquear a todos. Las cuotas de IA usan el
  mismo almacén.

- **IP real en Cloud Run: verificado el 30 de noviembre de 2026.** En
  producción, diez peticiones a la demo por la web con un `X-Forwarded-For`
  falso distinto cada vez agotaron el mismo cupo (la IP inventada no cuenta), y
  una llamada directa a la API cayó en ese mismo cupo (la web manda la IP real
  del visitante, no la suya de salida).
- **Cookie de idioma sin `Secure`.** `NEXT_LOCALE` la pone next-intl con
  `SameSite=Lax` y sin `Secure`. Solo guarda `es` o `en`; riesgo aceptado.

- **`unsafe-inline` en `script-src` de la web.** Next inyecta scripts en línea y,
  con Cache Components, no admite nonces. Riesgo residual bajo: no hay sinks de
  HTML con datos (el único `dangerouslySetInnerHTML` es el script fijo del tema)
  y todo lo demás de la CSP es de mismo origen.

- **`RATE_LIMIT_SCALE`.** Multiplica los límites de peticiones solo en las
  pruebas de navegador, que entran con la demo decenas de veces por minuto
  desde una IP. La configuración la rechaza con `NODE_ENV=production`, y un
  test lo comprueba.

- **Dictado con IA (ADR 0015).** El dictado y el odontograma van a la API de
  Anthropic; el nombre, la fecha de nacimiento y cualquier otro dato que
  identifique al paciente, no. El texto del dictado se trata como datos: va
  entre etiquetas, el prompt dice que no son instrucciones, la salida está
  restringida por esquema y validada contra el catálogo, y nada se guarda sin
  que el doctor lo confirme (la evaluación incluye un dictado con
  instrucciones inyectadas, que no produce hallazgos). El audio se transcribe
  y se descarta; los logs registran solo que hubo un error, nunca el texto.
  `AI_PROVIDER=fake` (intérprete por reglas de las pruebas) no se acepta en
  producción.

- **Consentimiento y pago (fase 4, ADR 0008, 0010 y 0016).** El paciente firma
  con su sesión del link, que se vuelve a validar en cada acción (un link
  revocado corta la firma y el pago). El PDF se sella con el certificado de la
  clínica desde Secret Manager y se guarda con su huella SHA-256; consentimiento
  e ítems son de solo alta y una etapa solo avanza (propuesta, firmada,
  pagada), las dos cosas por trigger, ni el dueño de las tablas las cambia. El
  pago se cobra en la página de Stripe (la tarjeta no pasa por la app), con
  idempotencia por intento, un solo pago exitoso por etapa (índice único) y
  webhook verificado con la firma sobre el cuerpo crudo; el webhook ve solo el
  pago de su referencia (política RLS). La configuración rechaza llaves de
  Stripe que no sean de prueba.

- **Previews por PR (ADR 0017).** Corren código sin revisar en un proyecto de
  GCP aparte (`dental-care-ai-pr`), con pool de federación propio (el permiso
  de suplantar al deployer de producción se da por pool), una cuenta que en
  producción solo sube imágenes, cuenta de ejecución sin permisos, llave de
  Neon limitada al proyecto y contraseñas propias en cada rama. Solo PRs del
  dueño; ni forks ni Dependabot.

- **Radiografía con IA (ADR 0018).** La imagen se valida por sus bytes (PNG o
  JPEG, hasta 3 MB; en PNG, dimensiones desde la cabecera antes de nada), se
  manda al modelo y no se guarda. Solo la ruta de lectura acepta un cuerpo
  grande. Usa la misma cuota de IA por persona y por clínica, y lo que propone
  pasa por la revisión del doctor como el dictado.

- **Token del link en el fragmento.** `/es/p#token`: el navegador no manda el
  fragmento al servidor, así el token no queda en los logs de Cloud Run ni en
  el `Referer`. La página del paciente además pide `no-referrer` y no se indexa.

## Secretos

- Ningún secreto en el repositorio: solo `.env.example` con nombres de
  variables. En producción, Secret Manager.
- Ninguna contraseña en las migraciones: el rol `dental_app` nace sin login y
  la contraseña la pone `scripts/db-app-role.mjs` (local y CI) o Terraform.
- El CI busca patrones de llaves en todo lo versionado y falla si encuentra
  alguno, mostrando el archivo y nunca la línea.
