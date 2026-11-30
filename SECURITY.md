# Seguridad

La seguridad es el diferenciador de este proyecto: cada categoría tiene un
control en el código y un test que corre en CI. Esta tabla se llena fase por
fase; una fila sin test no cuenta como cubierta.

Base: OWASP Top 10 (2025), OWASP API Security Top 10 (2023) y el checklist de
ciberseguridad GOES donde aplique.

Para reportar una vulnerabilidad, abrir un issue privado (GitHub Security
Advisories) en vez de uno público.

## OWASP API Security Top 10 (2023)

| Categoría                                            | Control                                                                                | Test                                                   | Estado                 |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------- |
| API1 Broken Object Level Authorization               | RLS por clínica (ADR 0003) y validación en la API                                      | BOLA entre clínicas y entre pacientes                  | Pendiente (fase 0)     |
| API2 Broken Authentication                           | Refresh rotativo con detección de reuso (ADR 0005), argon2id                           | Reuso, vencimiento, límite de intentos                 | Pendiente (fase 0)     |
| API3 Broken Object Property Level Authorization      | DTO de salida explícitos con Zod, sin devolver entidades crudas                        | Campos sensibles ausentes en respuestas                | Pendiente              |
| API4 Unrestricted Resource Consumption               | Límites por IP y por usuario, tope de cuerpo, tope de audio y de tokens                | Rate limit del login y del link público                | Pendiente              |
| API5 Broken Function Level Authorization             | Guard de rol (dueño, dentista, asistente)                                              | Asistente no puede firmar ni cobrar                    | Pendiente              |
| API6 Unrestricted Access to Sensitive Business Flows | Idempotencia del pago, bloqueo por token en el link                                    | Doble pago, fuerza bruta de fecha de nacimiento        | Pendiente (fase 2 y 4) |
| API7 Server Side Request Forgery                     | Sin fetch a URLs del usuario; salidas fijas                                            | Revisión estática                                      | Pendiente              |
| API8 Security Misconfiguration                       | Helmet, CSP, CORS acotado, sin X-Powered-By                                            | Cabeceras en cada respuesta                            | Pendiente              |
| API9 Improper Inventory Management                   | Rutas versionadas (`/v1`), OpenAPI generado                                            | Rutas no documentadas dan 404                          | Pendiente              |
| API10 Unsafe Consumption of APIs                     | Salida de Claude validada con Zod contra el catálogo FDI; webhooks de Stripe con firma | Salida inválida rechazada, webhook sin firma rechazado | Pendiente (fase 3 y 4) |

## OWASP Top 10 (2025)

| Categoría                                 | Control                                                  | Test                                     | Estado    |
| ----------------------------------------- | -------------------------------------------------------- | ---------------------------------------- | --------- |
| A01 Broken Access Control                 | RLS, guard de rol, link con token hasheado               | BOLA y enumeración de links              | Pendiente |
| A02 Security Misconfiguration             | Cabeceras de seguridad, errores genéricos                | Cabeceras y páginas de error             | Pendiente |
| A03 Software Supply Chain Failures        | Lockfile, `pnpm audit`, scripts de instalación limitados | `pnpm audit` en CI                       | Pendiente |
| A04 Cryptographic Failures                | TLS, hash de tokens, argon2id, firma PAdES               | Tokens nunca en claro en la base         | Pendiente |
| A05 Injection                             | Prisma parametrizado, Zod en cada entrada                | Inyección SQL en parámetros              | Pendiente |
| A06 Insecure Design                       | Eventos inmutables, la IA propone y el doctor confirma   | UPDATE y DELETE sobre eventos rechazados | Pendiente |
| A07 Authentication Failures               | ADR 0005                                                 | Ver API2                                 | Pendiente |
| A08 Software or Data Integrity Failures   | Sin scripts de terceros, CSP de mismo origen (ADR 0006)  | CSP presente y estricta                  | Pendiente |
| A09 Logging and Alerting Failures         | AuditLog de lectura y escritura, OpenTelemetry y Sentry  | Lectura de expediente deja registro      | Pendiente |
| A10 Mishandling of Exceptional Conditions | Filtro global de errores, falla cerrado                  | Errores sin detalles internos            | Pendiente |

## Secretos

- Ningún secreto en el repositorio: solo `.env.example` con nombres de
  variables. En producción, Secret Manager.
- El CI busca patrones de llaves en todo lo versionado y falla si encuentra
  alguno, mostrando el archivo y nunca la línea.
