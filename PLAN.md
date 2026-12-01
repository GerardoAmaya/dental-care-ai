# Dental Care AI: plan del proyecto

Fuente de verdad del alcance y las fases. `CLAUDE.md` dice cómo se trabaja; si
los dos se contradicen, gana este archivo.

Origen: `help-files/Dental Care AI plan del proyecto.docx` (29 de noviembre de
2026), con las decisiones del 29 de noviembre de 2026 ya aplicadas. Cada
decisión con alternativas tiene su ADR en `docs/adr/`.

## Resumen

Dental Care AI es un software para clínicas dentales que convierte la consulta
en un plan de tratamiento que el paciente entiende, firma y paga desde su
celular. Es un proyecto de portafolio construido a nivel producción: alcance
pequeño, ejecutado sin atajos.

La historia que cuenta: datos clínicos bien modelados, IA que propone y el
doctor confirma, 3D al servicio de una decisión real del paciente, y firma y
pagos como los que se usan en sistemas de gobierno.

El criterio para cada decisión: hacerlo bien desde el inicio, no "después lo
mejoro". Cada fase termina desplegada, probada y documentada.

## Alcance

Entran siete módulos; todo lo demás queda fuera de forma explícita.

| Módulo                           | Para quién       | Qué resuelve                                             |
| -------------------------------- | ---------------- | -------------------------------------------------------- |
| Odontograma 2D + 3D              | Dentista         | Registrar hallazgos rápido y verlos en 3D                |
| Dictado con IA                   | Dentista         | Voz a odontograma, plan y nota clínica, con confirmación |
| Plan y presupuesto               | Dentista         | Precios automáticos desde el plan                        |
| Link del paciente                | Paciente         | Ver su boca en 3D y entender cada tratamiento            |
| Consentimiento y pago por etapas | Paciente         | Aceptar, firmar y pagar por tratamiento                  |
| Línea de tiempo entre visitas    | Ambos            | Ver cómo evolucionó la boca                              |
| Panel de la clínica              | Dueño de clínica | Aceptación de planes y dinero pendiente                  |

**Fuera de alcance** (y se dice en el README): facturación electrónica,
inventario, contabilidad, agenda compleja, realidad aumentada, simulación de
sonrisa con IA generativa, chatbot genérico, la API de WhatsApp Business y
pasarelas de pago reales. Saber qué dejar fuera también es criterio.

## Arquitectura y stack

El navegador nunca habla directo con la IA ni con el proveedor de pagos: todo
pasa por la API, que valida y audita.

```
App del dentista (Next.js, odontograma 2D y 3D) ─┐
                                                  ├─> API NestJS ─┬─> PostgreSQL (Neon, con RLS)
Link del paciente (Next.js, /p/[token])  ─────────┘   auth y roles ├─> Cloud Storage (GLB y consentimientos)
                                                      hallazgos    ├─> Speech-to-Text y Claude
                                                      planes       ├─> PaymentProvider (Stripe en modo prueba)
                                                      firma y pago └─> Links wa.me (sin API)
                                                      auditoría
```

Todo corre en Cloud Run; la infraestructura vive en Terraform.

Monorepo con pnpm y Turborepo:

- `apps/web`: Next.js (App Router), app del dentista y ruta pública del paciente.
- `apps/api`: NestJS.
- `packages/shared`: esquemas Zod, tipos y catálogo FDI compartidos.
- `packages/odontogram`: componente 2D y 3D aislado y reutilizable (nace en la fase 1).
- `packages/ui`: design system (tokens, tema claro y oscuro).

Datos e infraestructura: PostgreSQL en **Neon** con Prisma (una rama de base
por PR), Cloud Run, Cloud Storage y Secret Manager. Proyecto de GCP:
`dental-care-ai`. Solo niveles gratuitos; el único gasto variable es la API de
Claude. Todo el entorno se levanta con Terraform.

Cloud Tasks queda fuera hasta que exista un trabajo de fondo real: el dictado
responde en vivo por streaming (ADR 0009).

## Dominio y modelo de datos

Los hallazgos se guardan como eventos que nunca se sobrescriben; el estado de
la boca en cualquier visita se calcula a partir de ellos. Esa única decisión
habilita la línea de tiempo, la auditoría y el deshacer (ADR 0002).

### Reglas del dominio

- Numeración FDI (11 a 48) y cinco superficies por pieza: oclusal o incisal,
  mesial, distal, vestibular, lingual o palatino.
- Cada hallazgo tiene estado: diagnóstico, plan, realizado o existente.
  Convención visual: rojo pendiente, azul realizado.
- Condiciones por superficie (caries, resina, sellante) y por pieza
  (endodoncia, corona, extracción, ausente, implante).

### Entidades núcleo

| Entidad                 | Para qué                                                 |
| ----------------------- | -------------------------------------------------------- |
| Clinic, User            | Multi-clínica con roles: dueño, dentista, asistente      |
| Patient, Visit          | Paciente y cada consulta                                 |
| FindingEvent            | Alta, cambio o baja de un hallazgo, con autor y visita   |
| Treatment, PriceList    | Catálogo y precios por clínica                           |
| TreatmentPlan, PlanItem | Plan versionado; cada ítem con estado de aceptación      |
| ShareLink               | Link del paciente: token con hash, expiración, revocable |
| Consent                 | Consentimiento firmado por ítem o por etapa              |
| PaymentIntent, Payment  | Pago por etapas, idempotente                             |
| AuditLog                | Quién vio o cambió qué expediente                        |

El estado actual de cada pieza vive además en una proyección (tabla de
lectura) para que el odontograma cargue rápido sin recalcular todos los eventos.

## Módulos clave

### Odontograma 2D + 3D

El dentista trabaja en 2D y el 3D se genera del mismo estado: una sola fuente
de verdad, dos vistas.

- 2D en SVG: clic por superficie, atajos de teclado (C, R, S, E, O, X, A, I),
  flechas entre piezas, deshacer.
- 3D en React Three Fiber con modelos GLB por pieza, cada corona dividida en
  cinco mallas (una por superficie), comprimidos con **Meshopt y texturas
  WebP** (ADR 0006).
- Tres vistas 3D: clínica (colores y encía transparente), hoy (realista) y
  después del plan.
- Sincronía en ambos sentidos y modo presentación para explicar en el sillón.
- Presupuesto de rendimiento: menos de 3 MB de modelos y respaldo 2D si el
  dispositivo no soporta WebGL.

### Dictado con IA

La IA propone y el doctor confirma; nada se aplica sin revisión.

- Voz a texto con Google Speech-to-Text (60 minutos gratis al mes).
- Texto a hallazgos con Claude y salida estructurada, validada con Zod contra
  el catálogo FDI.
- Respuesta en vivo por streaming, sin cola (ADR 0009).
- Vista de diferencias: qué se agregará, con casillas para descartar ítems.
- Nota clínica redactada desde el odontograma final, no desde el audio.

### Link del paciente

El paciente recibe por WhatsApp un link a su boca en 3D, con cada tratamiento
resaltado, explicado en lenguaje simple y con su precio.

- El envío es un link `wa.me` que abre el WhatsApp del dentista con el mensaje
  ya escrito; no hay API de Meta (ADR 0007).
- Token opaco aleatorio guardado como hash, con expiración y revocable.
- Verificación ligera (fecha de nacimiento) antes de mostrar datos clínicos,
  con límite de intentos por token y bloqueo temporal, además del límite por IP.
- Recorrido guiado igual al modo presentación del doctor.

### Consentimiento y pago por etapas

El paciente acepta tratamiento por tratamiento, firma y paga por etapas.

- El dentista agrupa el plan en etapas (por ejemplo: urgente, restauración,
  implante).
- Consentimiento informado por etapa, firmado en el celular. El PDF final se
  sella en el servidor con una firma PAdES propia (`pdf-lib` + `@signpdf`) y
  el certificado de la clínica guardado en Secret Manager (ADR 0008). El README
  aclara que una firma con validez legal plena requiere un proveedor acreditado.
- Pagos detrás de una interfaz `PaymentProvider` con un adaptador de Stripe en
  modo prueba, idempotencia por intento y webhooks verificados. Wompi queda
  fuera: exige registrarse como comercio con cuenta del Banco Agrícola.
- El estado de cada ítem (propuesto, aceptado, pagado, realizado) se ve en
  tiempo real en la app del dentista.

### Línea de tiempo entre visitas

Un deslizador recorre las visitas y el 2D y el 3D muestran la boca como estaba
en cada una.

- Calculada desde los eventos de hallazgos, sin duplicar datos.
- Comparación lado a lado entre dos visitas.
- Historial por pieza: qué se hizo, cuándo y quién.

### Panel de la clínica

Tres métricas que un dueño de clínica revisa cada semana.

- Tasa de aceptación de planes (ítems aceptados entre ítems propuestos).
- Dinero en tratamientos aceptados pero no realizados.
- Pacientes con plan pendiente sin cita en 30 días, con recordatorio por
  WhatsApp de un clic (link `wa.me`).

## Seguridad

La seguridad es el diferenciador del proyecto: se prueba en CI, no solo se
promete en el README.

- Autenticación con refresh tokens rotativos y detección de reuso, y control
  de acceso por rol (dueño, dentista, asistente).
- Aislamiento por clínica con Row Level Security en PostgreSQL, además de la
  validación en la API (ADR 0003).
- Tests automatizados de BOLA entre clínicas y pacientes, inyección SQL,
  enumeración de links y rate limiting del link público.
- Cifrado en tránsito y en reposo; secretos en Secret Manager, nunca en el
  repositorio.
- AuditLog de lectura y escritura de expedientes.
- Reporte de seguridad generado en cada PR, enlazado desde el README.

Base obligatoria: OWASP Top 10 y OWASP API Security Top 10, en su versión
vigente, más el checklist de ciberseguridad GOES donde aplique. Cada categoría
tiene al menos un control en el código y un test en CI. `SECURITY.md` mapea
cada categoría al control y al test que la cubre.

## Calidad y definición de terminado

Una funcionalidad está terminada solo cuando cumple las ocho condiciones; si
falta una, no se pasa a la siguiente.

1. TypeScript estricto y validación Zod compartida entre front y back.
2. Tests: unitarios (Vitest), de API (Supertest) y e2e del flujo (Playwright).
3. Estados de carga, vacío y error diseñados, no improvisados.
4. Mobile bien hecho: diseñado primero para celular (desde 320 px), áreas
   táctiles de al menos 44 px, sin scroll horizontal y probado en un teléfono
   real, no solo en el emulador.
5. Modo claro y oscuro: los dos salen de los mismos tokens, respetan la
   preferencia del sistema, tienen selector manual y cumplen contraste AA.
6. Accesible: navegación con teclado, foco visible y lectores de pantalla en
   lo básico.
7. Pasa los tests de seguridad del pipeline (OWASP).
8. Documentada: README actualizado y un ADR si hubo una decisión con
   alternativas.

Desde el día 1: CI en GitHub Actions, preview desplegado por PR, commits
convencionales, observabilidad con OpenTelemetry y Sentry, datos semilla con
pacientes ficticios e interfaz en español e inglés.

## Fases

Siete fases en 10 a 14 semanas; ninguna empieza hasta que la anterior está
desplegada, probada y documentada.

| Fase                         | Duración      | Entrega                                                                              |
| ---------------------------- | ------------- | ------------------------------------------------------------------------------------ |
| 0 Fundaciones                | 1 a 2 semanas | Documento de diseño, ADRs, monorepo, CI/CD, Terraform, autenticación y design system |
| 1 Núcleo clínico             | 2 a 3 semanas | Pacientes, hallazgos como eventos, odontograma 2D, catálogo, plan y presupuesto      |
| 2 3D y link del paciente     | 2 semanas     | Visor 3D sincronizado, modelos optimizados, link seguro y modo presentación          |
| 3 Dictado con IA             | 1 a 2 semanas | Voz a hallazgos, vista de diferencias y nota clínica redactada                       |
| **4 Consentimiento y pagos** | 2 semanas     | Etapas del plan, consentimiento firmado, pago idempotente y estado en tiempo real    |
| 5 Línea de tiempo y panel    | 1 a 2 semanas | Deslizador entre visitas, comparación, métricas de aceptación y recordatorios        |
| 6 Cierre                     | 1 semana      | Auditoría de seguridad y rendimiento, caso de estudio y video de 90 segundos         |

La fase 4 es el diferenciador del portafolio: firma y pagos reales en su flujo,
no simulados en la interfaz.

### Fase 0 en detalle

| Bloque                     | Contenido                                                                       | Estado                                                       |
| -------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Documentos                 | PLAN.md, CLAUDE.md, ADRs, SECURITY.md, README                                   | Hecho                                                        |
| Monorepo                   | pnpm + Turborepo, web, api, shared, ui                                          | Hecho                                                        |
| Autenticación y datos base | Clinic, User, RefreshToken, AuditLog con RLS; roles; usuario de demo; `/health` | Hecho                                                        |
| CI/CD                      | Lint, tipos, tests, seguridad, reporte por PR, preview por PR con rama de Neon  | Hecho: preview por PR probado el 1 de diciembre con el PR #2 |
| Terraform                  | Artifact Registry, Cloud Run, Secret Manager, Workload Identity Federation      | Hecho: aplicado el 30 de noviembre                           |
| Observabilidad             | OpenTelemetry + Sentry                                                          | Hecho; Sentry espera el DSN                                  |
| Design system              | Dirección visual elegida, tokens finales, selector de tema                      | Hecho: dirección A, Porcelana                                |

**Desplegada el 30 de noviembre de 2026:** https://web-548809583346.us-east1.run.app
(API en https://api-548809583346.us-east1.run.app). Verificado en producción:
salud de la API con la base, demo, pacientes, refresco silencioso, salida,
cookies `Secure` y `HttpOnly`, cabeceras de seguridad y la IP real del
visitante detrás del proxy. Falta la prueba en un teléfono real.

**Verificación de la fase 0:** desde un teléfono real se abre la URL
desplegada, se entra con el usuario de demo, se cambia idioma y tema; el CI
está en verde con el test de BOLA corriendo; `terraform apply` levanta el
entorno desde cero.

### Fase 1 en detalle

Empezó el 30 de noviembre de 2026 por indicación del dueño, con la prueba de
la fase 0 en un teléfono real todavía pendiente.

**Estado:** modelo de datos, dominio compartido, API, odontograma 2D
interactivo, presupuesto en vivo y lista de precios: hechos, con pruebas y
desplegados. El odontograma vive en `packages/odontogram`. Falta la verificación en un
teléfono real.

**Objetivo:** la dentista registra hallazgos en un odontograma 2D, el sistema
arma el plan con los precios de su clínica y muestra el presupuesto. Todo sobre
eventos inmutables (ADR 0002).

| Bloque             | Contenido                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modelo de datos    | `Visit`; `FindingEvent` solo de alta (agregar, cambiar, quitar), con autor, visita y momento; proyección del estado actual por pieza y superficie, actualizada en la misma transacción; catálogo `Treatment` y `PriceList` por clínica; `TreatmentPlan` versionado y `PlanItem` con el precio copiado al momento de proponer. Cada tabla con RLS forzado, sus `GRANT` y sin DELETE |
| Dominio compartido | Función pura que pliega eventos en estado, en `packages/shared`, con pruebas exhaustivas: combinaciones válidas de condición y alcance, transiciones de estado, deshacer como evento inverso                                                                                                                                                                                       |
| API                | Crear paciente y visita; registrar hallazgos en lote con llave de idempotencia; odontograma de una visita cualquiera; lista de precios (solo dueño); planes y presupuesto. Primer test de rol real: la asistente registra hallazgos pero no cambia precios                                                                                                                         |
| Odontograma 2D     | `packages/odontogram` (se mueve desde la web): clic por superficie, atajos C, R, S, E, O, X, A, I, flechas entre piezas, deshacer; usable solo con teclado y en celular                                                                                                                                                                                                            |
| Plan y presupuesto | Pantalla del plan con totales (`formatMoney`), lista de precios editable para el dueño                                                                                                                                                                                                                                                                                             |
| Pruebas            | Plegado de eventos; BOLA en las tablas nuevas; eventos sin UPDATE ni DELETE; registrar hallazgos solo con teclado en Playwright; el total del presupuesto coincide con la lista de precios                                                                                                                                                                                         |
| ADRs               | 0012 esquema de eventos y actualización de la proyección; 0013 dinero en centavos enteros y precio copiado en cada ítem del plan                                                                                                                                                                                                                                                   |

**Verificación de la fase 1:** en producción, la dentista registra cinco
hallazgos con el teclado en escritorio y con el dedo en un teléfono, deshace
uno, y el presupuesto coincide con la lista de precios de su clínica; la
historia del paciente muestra cada evento con su autor.

### Fase 2 en detalle

**Objetivo:** el paciente recibe un link seguro, abre su boca en 3D en el
celular y entiende cada tratamiento con su precio. La dentista usa la misma
vista en el sillón (modo presentación).

| Bloque             | Contenido                                                                                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Link del paciente  | `ShareLink`: token opaco de 256 bits guardado como hash, expiración, revocación; verificación con la fecha de nacimiento, límite por IP y bloqueo por token tras varios intentos; auditoría de cada apertura. Ruta pública `/p/[token]` sin sesión de clínica |
| Envío por WhatsApp | Botón que arma el link `wa.me` con el mensaje en el idioma del paciente, sin datos clínicos (ADR 0007)                                                                                                                                                        |
| Vista del paciente | Su odontograma, cada tratamiento pendiente explicado en palabras simples, el precio y el total; mobile primero                                                                                                                                                |
| Visor 3D           | React Three Fiber con piezas generadas por código (ADR 0014): cada corona con sus cinco superficies, coloreadas desde el mismo estado que el 2D; tres vistas (clínica, hoy y después del plan); respaldo 2D sin WebGL; menos de 3 MB                          |
| Modo presentación  | Recorrido guiado tratamiento por tratamiento, el mismo en el sillón y en el link                                                                                                                                                                              |
| Pruebas            | Enumeración de links (OWASP API6), fuerza bruta de la fecha de nacimiento, link vencido y revocado, BOLA del link contra otra clínica; e2e del paciente en el celular                                                                                         |

**Estado:** link del paciente (API e interfaz), envío por WhatsApp, vista del
paciente con su presupuesto, visor 3D con tres vistas y respaldo 2D, y modo
presentación: hechos, con pruebas. Falta la verificación en un teléfono real.

**Verificación de la fase 2:** en producción, la dentista manda el link por
WhatsApp, el paciente lo abre en un teléfono real, verifica su fecha de
nacimiento, ve su boca en 3D y el total coincide con el presupuesto.

### Fase 3 en detalle

**Objetivo:** el dentista dicta en el sillón, ve la propuesta de la IA llenarse
en vivo, desmarca lo que no va y lo agrega al odontograma; al final pide un
borrador de la nota clínica, lo corrige y lo guarda (ADR 0009 y 0015).

| Bloque               | Contenido                                                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Voz a texto          | Grabación en el navegador (Opus, hasta 55 s) y Google Speech-to-Text desde la API con la cuenta de servicio; opcional: sin él, el dictado se escribe o se pega                      |
| Interpretación       | Claude con salida estructurada y streaming; cada ítem validado contra el catálogo FDI; lo inválido o ambiguo queda como "no reconocido"; el odontograma actual da contexto          |
| Vista de diferencias | Propuestas en vivo: nuevo o cambio de estado, con la cita del dictado; casillas para descartar; solo lo marcado entra como lote normal marcado `dictation`, y se deshace igual      |
| Nota clínica         | Borrador desde el odontograma y los cambios de la consulta (no desde el audio), en el idioma de la interfaz; el doctor lo edita y guarda; cada guardado es una versión de solo alta |
| Seguridad y costo    | Sin datos que identifiquen al paciente en el prompt; dictado tratado como datos; topes por persona y por clínica; audio de 1 MB como máximo; logs sin texto ni audio                |
| Pruebas              | Unitarias del lector en vivo y de la validación; API con un intérprete por reglas (`AI_PROVIDER=fake`); e2e del flujo en celular y escritorio; evaluación contra el modelo real     |

**Estado:** dictado escrito y por voz, propuesta en vivo con casillas, nota
clínica con versiones y evaluación del modelo (12 de 12): hechos, con pruebas.
Falta probar la grabación en un teléfono real.

**Verificación de la fase 3:** en producción, la dentista dicta tres hallazgos
desde el celular, descarta uno, agrega los otros dos y guarda la nota
corregida; el historial los marca como dictados.

### Fase 4 en detalle

**Objetivo:** el paciente acepta su plan etapa por etapa desde el link: lee el
consentimiento, firma con el dedo y paga la etapa; la dentista ve el estado de
cada etapa en la ficha sin recargar (ADR 0008, 0010 y 0016).

| Bloque          | Contenido                                                                                                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Etapas del plan | La dentista agrupa el presupuesto en etapas con nombre y orden. Al publicar, cada ítem guarda su precio (foto del precio): cambiar la lista de precios después no cambia lo que el paciente aceptó |
| Consentimiento  | Texto por etapa con sus tratamientos y precios; el paciente escribe su nombre y firma en el celular; el servidor arma el PDF, guarda su huella SHA-256 y lo sella con PAdES propio                 |
| Pago            | `PaymentProvider` con Stripe Checkout en modo prueba, idempotencia por intento y webhook con firma verificada; una etapa se paga solo después de firmada, y una sola vez                           |
| Estado          | Propuesta, aceptada (firmada), pagada y realizada (cuando todos sus hallazgos están hechos); la ficha se actualiza sola mientras está abierta                                                      |
| Pruebas         | Firma sin sesión del paciente, etapa de otra clínica, doble pago, webhook sin firma o repetido, PDF alterado detectado; e2e: firmar y pagar la primera etapa en el celular                         |

**Estado:** etapas con foto del precio, consentimiento firmado en el celular y
sellado con PAdES (huella SHA-256, verificada en las pruebas con un byte
alterado), pago idempotente con webhook verificado y estado que se actualiza
solo en la ficha: hechos, con pruebas. Stripe en modo prueba activo en
producción, con webhook registrado y, al volver de pagar, consulta directa a
Stripe como respaldo del webhook.

**Verificación de la fase 4:** en un teléfono real, la paciente firma la
primera etapa, abre el PDF y la paga con la tarjeta de prueba 4242; la ficha
de la dentista pasa a "Pagada" sin recargar.

### Fase 5 en detalle

**Objetivo:** ver cómo evolucionó la boca entre consultas y darle a la dueña
las tres cifras que revisa cada semana.

| Bloque          | Contenido                                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Línea de tiempo | Deslizador entre consultas; el odontograma muestra la boca después de cada una, plegando todos los eventos hasta ella (sin copias del estado, ADR 0012)         |
| Comparación     | Dos consultas lado a lado y la lista de lo que cambió: agregado, quitado o cambio de estado                                                                     |
| Historial       | Por pieza, en la ficha: qué se hizo, cuándo y quién                                                                                                             |
| Panel           | Aceptación (ítems firmados entre propuestos), dinero aceptado y sin hacer (y cuánto ya está pagado), pacientes con plan pendiente y más de 30 días sin consulta |
| Recordatorio    | Link `wa.me` de un clic con el nombre y la clínica, sin datos clínicos (ADR 0007)                                                                               |
| Pruebas         | La línea de tiempo y la diferencia sobre la historia sembrada; BOLA; el panel por clínica y vedado a la asistente; e2e del panel y la comparación               |

**Estado:** hechos, con pruebas, sobre la historia sembrada de José Antonio
Martínez (tres consultas y tres etapas).

### Fase 6 en detalle

| Bloque                   | Estado                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Auditoría de seguridad   | Hecha: revisión independiente de las fases 3 a 5, una alta y seis bajas o medias corregidas y probadas (SECURITY.md)                         |
| Rendimiento              | Medido en producción: 3D visible en unos 2 s en celular simulado (CPU ×4, red lenta), 241 KB del 3D, LCP de la portada 0,5 s                 |
| Caso de estudio          | Hecho: [docs/case-study.md](docs/case-study.md), en inglés                                                                                   |
| Video de 90 segundos     | Pendiente (lo graba el dueño): dictar, ver el odontograma llenarse, abrir el link en el celular, firmar y pagar la primera etapa             |
| Verificación en celular  | Pendiente (el dueño): fases 0 a 5 y la grabación de audio en un teléfono real                                                                |
| Previews por PR          | Hecho y verificado con el PR #2: proyecto de GCP aparte, rama de Neon con contraseñas propias, link en el PR y limpieza al cerrar (ADR 0017) |
| 3D en la línea de tiempo | Hecho: el visor 3D muestra la boca de la consulta elegida en el deslizador                                                                   |

### Fase 7 en detalle (extra)

**Estado:** banco de pruebas hecho (ADR 0018): panorámicas sintéticas desde el
odontograma con caries ocultas al azar, en nivel fácil y difícil, y lectura con
Claude como sugerencia dentro de la ficha (radiografía de ejemplo con su
calificación, o una subida por el doctor; la imagen no se guarda). En el caso
más realista encuentra 19 de 24 caries ocultas, con la superficie correcta en
todas y cero falsas alarmas. Queda como siguiente paso medir sobre un dataset
público de panorámicas reales y, si conviene, entrenar un modelo propio.

## Herramientas para Claude Code

- Skill de diseño: frontend-design (oficial de Anthropic). Impeccable queda fuera porque se solapa con ella.
- shadcn MCP y skill, para componentes reales del registro.
- Playwright MCP, para abrir el sitio, tomar capturas y corregir lo que se ve.
- Figma queda fuera: el diseño se lleva directo a código con tokens.

## Presentación y extra opcional

El proyecto se presenta en tres piezas, en inglés:

- Demo en vivo con usuario de prueba de un clic y datos ficticios.
- Caso de estudio: problema, decisiones y alternativas descartadas, métricas
  (tiempo de carga del 3D, cobertura de tests, resultado del reporte de
  seguridad).
- Video de 90 segundos: el dentista dicta, el odontograma se llena, el
  paciente abre el link en el celular, firma y paga la primera etapa.

Extra opcional, solo si todo lo anterior quedó impecable: radiografía con IA
(fase 7, 2 a 3 semanas). Primero un banco de pruebas: panorámicas sintéticas
generadas desde el odontograma con caries ocultas al azar, analizadas con
Claude, con un puntaje de aciertos, piezas ocultas encontradas y falsas
alarmas. Después, si hay tiempo, un modelo propio entrenado con un dataset
público de panorámicas, con sus métricas reales en el caso de estudio. Siempre
presentada como sugerencia, nunca como diagnóstico.
