# CLAUDE.md

Contexto del proyecto para Claude Code. `PLAN.md` es la fuente de verdad del
alcance y las fases; este archivo dice cómo se trabaja y qué ya está decidido.
Si se contradicen, gana `PLAN.md`.

## Qué es

Software para clínicas dentales: la consulta se convierte en un plan de
tratamiento que el paciente entiende, firma y paga desde su celular. Proyecto
de portafolio a nivel producción. Datos de pacientes siempre ficticios.

Principio que no se negocia: **la IA propone y el doctor confirma.** Nada que
salga del modelo se guarda en el expediente sin una confirmación explícita.

## Acuerdos de trabajo

- Explicar el plan antes de escribir código y esperar aprobación en todo lo
  que no sea un cambio pequeño y obvio.
- Todo el código en inglés: variables, funciones, archivos, rutas, tablas y
  commits. Los comentarios del código van en español.
- Nunca rayas largas (em dash) en textos de la interfaz ni en la documentación:
  comas, dos puntos, paréntesis o punto.
- Commits convencionales en inglés que dicen qué cambia para quien usa el
  sistema (`feat(odontogram): ...`, `fix(auth): ...`). Nada de commit ni push
  sin que el dueño lo pida.
- Una decisión con alternativas lleva su ADR en `docs/adr/` (plantilla en
  `docs/adr/0000-template.md`). Si se revierte una decisión, que sea con un
  motivo nuevo y quede escrito.
- Las decisiones se respaldan con lo medido, no con lo supuesto.

## Secretos

- Se pueden usar valores reales de secretos cuando la tarea lo requiera, pero
  **nunca se imprimen**: ni en la terminal, ni en logs, ni en archivos
  versionados, ni en mensajes. Para comprobar una llave se compara su huella
  (`shasum`) o su formato, nunca el valor.
- Todo `.env` real va en `.gitignore`; solo `.env.example` se versiona, con
  nombres de variables y valores de ejemplo. Cada variable nueva se documenta
  ahí.
- En producción la fuente de verdad es Secret Manager.
- Los scripts cargan el `.env` de la raíz en tiempo de ejecución
  (`process.loadEnvFile`), sin imprimirlo.

## Stack

- Monorepo pnpm 11 + Turborepo, Node 22 o superior.
- `apps/web`: Next.js 16 (App Router, `proxy.ts`), next-intl, React 19.
  Antes de tocar Next, leer la guía en `node_modules/next/dist/docs/`: esta
  versión cambia APIs respecto a lo conocido.
- `apps/api`: NestJS 12 + Prisma 7 (cliente generado en `src/generated/`).
- `packages/shared`: esquemas Zod, tipos y catálogo FDI. Se compila antes de
  usarse (`pnpm build` o `pnpm dev` lo hacen).
- `packages/ui`: tokens de diseño y tema.
- PostgreSQL 17: Docker en local y en CI, Neon en preview y producción.
- GCP (proyecto `dental-care-ai`): Cloud Run, Cloud Storage, Secret Manager.
  Terraform en `infra/`. Solo niveles gratuitos.

## Estructura

```
apps/web/            Next.js: app del dentista y ruta pública del paciente
apps/web/messages/   es.json y en.json, con exactamente las mismas llaves
apps/api/            NestJS + Prisma (prisma/ con el esquema y migraciones)
packages/shared/     Zod, tipos y catálogo FDI compartidos
packages/ui/         tokens.css, utilidades de tema y componentes base
packages/odontogram/ odontograma en SVG (solo lectura o editable)
docs/adr/            decisiones de arquitectura
examples/radiographs/ panorámicas sintéticas con su respuesta, para probar la IA
infra/               Terraform (fase 0, bloque 5)
help-files/          material de origen del plan (no se versiona)
```

## Dominio

- Numeración FDI 11 a 48, cinco superficies por pieza. El catálogo vive en
  `packages/shared` y es la única lista válida: la API y la IA se validan
  contra él.
- Los hallazgos son eventos inmutables (`FindingEvent`). Nunca se hace UPDATE
  ni DELETE sobre un evento; se agrega uno nuevo. El estado se proyecta.
- Rojo y azul quedan reservados para el odontograma (rojo pendiente, azul
  realizado). La interfaz usa el color de marca.

## Seguridad

- Aislamiento por clínica con RLS (ADR 0003). Toda consulta de datos de una
  clínica pasa por el cliente con alcance de clínica, que abre una transacción
  y fija `app.clinic_id` con `SET LOCAL`. La API se conecta con un rol sin
  privilegios de dueño; las tablas usan `FORCE ROW LEVEL SECURITY`.
- Cada categoría de OWASP Top 10 y OWASP API Top 10 tiene un control y un test
  en CI, mapeados en `SECURITY.md`.
- El link del paciente usa un token opaco guardado como hash, con expiración,
  revocación, límite por IP y límite de intentos por token. El token viaja en
  el fragmento de la URL (`/es/p#token`), nunca en la ruta ni en la query: el
  navegador no lo manda al servidor, así no queda en logs ni en el Referer.
- Errores al cliente sin detalles internos; logs sin datos clínicos ni secretos.

### Base de datos y roles

- Tres roles: `dental_owner` (dueño de las tablas: migraciones y semilla),
  `dental_app` (la API) y, solo en local, el superusuario de Docker. El dueño
  se crea igual que en Neon: sin superusuario y con `BYPASSRLS`. La barrera de
  RLS es `dental_app`, que no tiene `BYPASSRLS` ni membresías.
- Datos de una clínica: siempre con `ClinicDb.run(scope, tx => ...)`
  (`apps/api/src/common/clinic-db.service.ts`), además del `where` explícito
  por `clinicId`. Nunca `PrismaService` directo para esas tablas.
- Toda migración que crea una tabla declara sus `GRANT` a `dental_app` (sin
  DELETE en expedientes), activa RLS con `FORCE` y crea su política.
- `user` y `refresh_token` solo se tocan con las funciones `app_auth.*`
  (`SECURITY DEFINER`, `search_path` fijo). Corren como el dueño, que salta
  RLS: nunca leen tablas de clínica y solo reciben valores ya verificados.
- La web reenvía `/api/v1/*` a la API desde `proxy.ts`, en tiempo de
  ejecución. No usar `rewrites` de `next.config`: se fijan al compilar.
- Ruta nueva: exige sesión por defecto. Solo se abre con `@Public()` y un
  motivo; se restringe con `@Roles()`.

## IA (fase 3)

- La IA propone y la API nunca escribe hallazgos: devuelve propuestas y la web
  manda lo confirmado como lote normal con `source: 'dictation'`.
- Claude con salida estructurada y streaming (`apps/api/src/dictation`), modelo
  en `AI_MODEL`. Al modelo nunca van datos que identifiquen al paciente.
- Pruebas con `AI_PROVIDER=fake` (prohibido en producción). Un cambio de prompt
  se mide con `pnpm --filter @dental/api eval:dictation` antes de subirlo.

## Observabilidad

- API: `apps/api/src/instrumentation.ts` se carga con `node --import` antes que
  la app. En la imagen la API va empaquetada (`scripts/bundle.mjs`, ADR 0020):
  un módulo que OpenTelemetry deba parchear va en `EXTERNAL`. Sentry solo con `SENTRY_DSN`; trazas solo con `TRACING_EXPORTER`
  (`gcp` en Cloud Run, `console` en local). Web: `apps/web/instrumentation.ts`
  (errores del servidor a Sentry, solo con DSN).
- Nunca datos clínicos ni credenciales en logs, trazas o Sentry: sin PII, sin
  cuerpos, cookies, cabeceras sensibles ni valores de consultas.

## Despliegue

- `infra/` (Terraform) con la configuración `personal` de gcloud, nunca la de
  trabajo: `infra/scripts/tf.sh plan|apply`. Ver `infra/README.md`.
- `.github/workflows/deploy.yml` despliega `main` cuando el CI pasa: imágenes,
  migraciones en Neon con el rol dueño, revisiones de Cloud Run y prueba de
  humo. Se salta hasta que existan las variables del repositorio.

## i18n

- next-intl con rutas `/es` y `/en`. Español es el idioma por defecto.
- Ningún texto fijo en componentes: todo en `apps/web/messages/es.json` y
  `en.json`, con las mismas llaves (lo revisa `pnpm --filter @dental/web lint`).
  Incluye alt, aria-label y metadatos.
- Precios, fechas y números con los formateadores de next-intl.

## Diseño

- Colores, tipografía, espaciado, radios y sombras se definen una vez en
  `packages/ui/src/tokens.css`. Prohibido usar valores sueltos en componentes
  (lo revisa `scripts/check-tokens.mjs`). Para transparencias,
  `color-mix(in srgb, var(--token) N%, transparent)`.
- Claro y oscuro salen de los mismos tokens: `<html data-theme="light|dark">`,
  elección guardada primero y luego `prefers-color-scheme`, fijado por un
  script en `<head>` antes de pintar. Contraste AA en ambos.
- Prohibidos los tics de IA: gradientes morados, fondo crema con acento
  terracota, emojis como íconos, tarjetas idénticas con la misma sombra,
  etiquetas en mayúsculas sobre cada título.
- Mobile primero desde 320 px, áreas táctiles de al menos 44 px, sin scroll
  horizontal.
- Toda pantalla nueva se revisa con capturas en escritorio y móvil, en ambos
  temas, antes de darla por terminada.
- Dirección visual: A, "Porcelana" (blancos con tinte verde, tinta grafito,
  jade como marca; Instrument Sans e IBM Plex Mono para datos). Referencia:
  https://claude.ai/artifact/2W6oJE6hsXsz7BQdRSBYcL
- Componentes base en `packages/ui` (`Button`, `Field`, `Icon` con íconos
  propios en SVG). Antes de escribir un control nuevo, usar o extender estos.
- Movimiento: Motion (`motion/react`) para estados de la interfaz,
  `<ViewTransition>` de React para pasar entre pantallas, CSS para lo pequeño.
  Duraciones cortas (tokens `--duration-*` y `motion.ts`), solo `transform` y
  `opacity`, y con `prefers-reduced-motion` todo es inmediato. Un solo momento
  orquestado por pantalla; el contenido nunca depende de una animación.
- Dinero con `formatMoney` (`apps/web/lib/format.ts`): convención de El
  Salvador, "$1,540".
- El trabajo de interfaz usa la skill frontend-design: primero se define la
  dirección visual y después se escribe el código.

## 3D (desde la fase 2)

- Las piezas se generan por código (ADR 0014) en `packages/odontogram/src/three`:
  sin modelos que descargar. three.js se importa solo desde
  `@dental/odontogram/three` con `next/dynamic` y sin SSR.
- Si algún día se usan modelos: GLB con Meshopt (`EXT_meshopt_compression`) y texturas WebP. Nunca Draco: su
  decodificador se descarga de un tercero y obliga a abrir la CSP (ADR 0006).
- Menos de 3 MB de modelos en total y respaldo 2D sin WebGL.
- Todo recurso de terceros lleva su crédito en `CREDITS.md`.

## Comandos

| Comando                                      | Para qué                                                        |
| -------------------------------------------- | --------------------------------------------------------------- |
| `pnpm dev`                                   | Web en :3000 y API en :4000                                     |
| `pnpm build`                                 | Compila todo con Turborepo                                      |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | Calidad, en todo el monorepo                                    |
| `pnpm db:up` / `pnpm db:down`                | Postgres local en Docker (127.0.0.1:5435)                       |
| `pnpm db:migrate`                            | Migraciones y login de dental_app                               |
| `pnpm db:seed`                               | Borra y siembra datos ficticios (2 clínicas, 5 usuarios)        |
| `pnpm test:e2e`                              | Pruebas de API contra `dental_test` (necesita `pnpm db:up`)     |
| `TEST_LOGS=1 pnpm test:e2e`                  | Igual, mostrando los errores de la app                          |
| `pnpm --filter @dental/web test:e2e`         | Flujo en el navegador (Playwright, web en :3100 y API en :4100) |
