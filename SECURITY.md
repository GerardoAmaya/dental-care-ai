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
(aislamiento), `apps/api/test/app.spec.ts` (cabeceras y errores) y
`apps/web/e2e/session.spec.ts` (flujo en el navegador, celular y escritorio).

## OWASP API Security Top 10 (2023)

| Categoría                                            | Control                                                                                                                  | Test                                                                                                                          | Estado                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| API1 Broken Object Level Authorization               | RLS con `FORCE` por clínica, filtro explícito en la API, 404 igual para ajeno e inexistente (ADR 0003)                   | bola: cada clínica ve lo suyo; id ajeno da 404; en la base con el rol de la API, sin contexto 0 filas y sin escritura cruzada | Cubierto                                                                      |
| API2 Broken Authentication                           | argon2id, access JWT de 15 min, refresh opaco rotativo con detección de reuso y rotación atómica en SQL (ADR 0005)       | auth: reuso revoca la familia, refrescos simultáneos, logout, JWT alterado y `alg: none`                                      | Cubierto                                                                      |
| API3 Broken Object Property Level Authorization      | Respuestas con `select` explícito y esquemas Zod de salida                                                               | auth: la sesión no expone hash ni contraseña                                                                                  | Parcial: crece con cada endpoint                                              |
| API4 Unrestricted Resource Consumption               | Límite por IP y correo en login, por IP en demo y refresh, tope de cuerpo de 100 kB                                      | auth: sexto intento da 429 con `Retry-After`; app: 413                                                                        | Parcial: límite en memoria por instancia; tope de audio y tokens en la fase 3 |
| API5 Broken Function Level Authorization             | Guard global que deniega por defecto (`@Public()` explícito) y `@Roles()`                                                | bola: sin sesión 401                                                                                                          | Parcial: el test de rol llega con la primera ruta restringida (fase 1)        |
| API6 Unrestricted Access to Sensitive Business Flows | Idempotencia del pago, bloqueo por token en el link                                                                      | Doble pago, fuerza bruta de fecha de nacimiento                                                                               | Pendiente (fase 2 y 4)                                                        |
| API7 Server Side Request Forgery                     | La API no hace fetch a URLs del usuario                                                                                  | Revisión estática                                                                                                             | Pendiente                                                                     |
| API8 Security Misconfiguration                       | API: Helmet (CSP `none`, HSTS, sin marcos), CORS solo a la web, sin `X-Powered-By`. Web: CSP de mismo origen, COOP, HSTS | app: cabeceras y CORS; e2e web: CSP en cada página                                                                            | Cubierto                                                                      |
| API9 Improper Inventory Management                   | Rutas versionadas (`/v1`), 404 en JSON fuera de ellas                                                                    | app: rutas desconocidas dan 404                                                                                               | Parcial: OpenAPI generado pendiente                                           |
| API10 Unsafe Consumption of APIs                     | Salida de Claude validada con Zod contra el catálogo FDI; webhooks de Stripe con firma                                   | Salida inválida rechazada, webhook sin firma rechazado                                                                        | Pendiente (fase 3 y 4)                                                        |

## OWASP Top 10 (2025)

| Categoría                                 | Control                                                                                                                                                  | Test                                                               | Estado                                                   |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------- |
| A01 Broken Access Control                 | RLS, guard global, revisión de `Origin` y `Sec-Fetch-Site` en peticiones que cambian datos, cookies `SameSite=Strict`                                    | bola; auth: CSRF desde otro origen da 403                          | Cubierto                                                 |
| A02 Security Misconfiguration             | Cabeceras de seguridad en API y web, errores genéricos, rol de base sin privilegios de dueño                                                             | app; e2e web; bola: el rol de la API no lee contraseñas ni tokens  | Cubierto                                                 |
| A03 Software Supply Chain Failures        | Lockfile congelado en CI, scripts de instalación limitados (`allowBuilds`), overrides de parches, Dependabot semanal                                     | CI: `pnpm audit --audit-level=moderate` falla el build             | Cubierto                                                 |
| A04 Cryptographic Failures                | Refresh token guardado como SHA-256, argon2id, JWT HS256 con secreto de 32+ caracteres validado al arrancar                                              | auth: cookies HttpOnly; env: secreto corto rechazado sin mostrarlo | Parcial: TLS y firma PAdES con el despliegue y la fase 4 |
| A05 Injection                             | Prisma parametrizado, Zod en cada entrada, ids validados como UUID                                                                                       | bola: inyección en el id da 404 sin detalles                       | Cubierto                                                 |
| A06 Insecure Design                       | La IA propone y el doctor confirma; eventos inmutables; expedientes sin DELETE                                                                           | bola: DELETE de paciente y de auditoría denegado                   | Parcial: eventos en la fase 1                            |
| A07 Authentication Failures               | ADR 0005; mismo 401 y mismo tiempo para correo inexistente y contraseña equivocada; la cuenta demo no acepta contraseña                                  | auth                                                               | Cubierto                                                 |
| A08 Software or Data Integrity Failures   | Sin scripts ni CDNs de terceros; CSP de mismo origen (`script-src` con `unsafe-inline` por Next, ver nota); Meshopt sin decodificador externo (ADR 0006) | e2e web: CSP presente con `connect-src` y `frame-ancestors`        | Cubierto                                                 |
| A09 Logging and Alerting Failures         | AuditLog de login, demo, lectura de expediente y reuso de refresh; solo INSERT y SELECT                                                                  | bola: abrir un expediente deja registro; UPDATE y DELETE denegados | Parcial: OpenTelemetry y Sentry en el bloque 6           |
| A10 Mishandling of Exceptional Conditions | Filtro global de errores, RLS falla cerrado sin contexto                                                                                                 | app: errores sin detalles internos; bola: sin contexto 0 filas     | Cubierto                                                 |

## Pendientes conocidos

- **Límite de peticiones por instancia.** Vive en memoria: con N instancias de
  Cloud Run el límite real es N veces el configurado. Se resuelve con un
  almacén compartido o con el WAF al desplegar.
- **IP real detrás de la web.** El navegador llega a la API a través de la web
  (`/api/v1`). Al desplegar hay que fijar `TRUST_PROXY` según los saltos reales
  para que el límite por IP use la IP del visitante y no la de la web.

- **`unsafe-inline` en `script-src` de la web.** Next inyecta scripts en línea y,
  con Cache Components, no admite nonces. Riesgo residual bajo: no hay sinks de
  HTML con datos (el único `dangerouslySetInnerHTML` es el script fijo del tema)
  y todo lo demás de la CSP es de mismo origen.

## Secretos

- Ningún secreto en el repositorio: solo `.env.example` con nombres de
  variables. En producción, Secret Manager.
- Ninguna contraseña en las migraciones: el rol `dental_app` nace sin login y
  la contraseña la pone `scripts/db-app-role.mjs` (local y CI) o Terraform.
- El CI busca patrones de llaves en todo lo versionado y falla si encuentra
  alguno, mostrando el archivo y nunca la línea.
