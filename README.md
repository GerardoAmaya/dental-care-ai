<div align="center">

# Dental Care AI

**AI-assisted dentistry: the visit becomes a treatment plan the patient
understands, signs and pays for from their phone.**

[Live demo](https://web-548809583346.us-east1.run.app) ·
[Case study](docs/case-study.md) ·
[Architecture decisions](docs/adr) ·
[Security](SECURITY.md)

[![CI](https://github.com/GerardoAmaya/dental-care-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/GerardoAmaya/dental-care-ai/actions/workflows/ci.yml)

<img src="docs/media/landing.gif" alt="Home page: a dictation is typed, the findings appear in the 3D mouth and the price adds up, then the AI scans a radiograph and marks a caries" width="860">

</div>

> Portfolio project built to production standards. Every patient is
> fictitious. The interface is in Spanish (default) and English, light and
> dark.

**Try it:** open the [live demo](https://web-548809583346.us-east1.run.app)
and tap "Probar la demo". Payments run in Stripe test mode: card
`4242 4242 4242 4242`, any future date, any CVC. To try the AI reading with
your own image, use the panoramics in [examples/radiographs](examples/radiographs).

## The idea in one rule

**The AI proposes and the dentist confirms.** Nothing the model says reaches
the patient's record until the dentist checks it. Findings are immutable
events, so every change keeps its author, its time and its source (by hand,
dictation or radiograph).

## A visit, start to finish

### 1. Dictate and the chart fills itself

The dentist speaks or types what they see. Claude turns it into findings with
structured output, streamed while it reads, validated against the FDI catalog.
The dentist unchecks what does not apply and adds the rest.

<img src="docs/media/dictation.gif" alt="A dictation is typed, the AI proposes four findings with the words that support each one, ready to confirm" width="860">

Measured on 12 test dictations (two out of catalog, one prompt injection):
12 exact, median 2.1 s ([ADR 0015](docs/adr/0015-dictado-con-salida-estructurada.md)).

### 2. A second opinion on the radiograph

The AI reads a panoramic and suggests caries and existing work it sees. It is
labeled a suggestion, never a diagnosis, and the image is not stored. The
sample radiograph hides caries at random, so the app grades the AI on the
spot.

<img src="docs/media/radiograph.gif" alt="A synthetic panoramic is read by the AI, which finds 2 of 3 hidden caries with no false alarms and lists each suggestion to confirm" width="860">

| Synthetic panoramics, 12 cases per run | Hidden caries found | False alarms | Median |
| -------------------------------------- | ------------------- | ------------ | ------ |
| Easy tier, realistic charts            | 24 of 24            | 0            | 5.6 s  |
| Hard tier, realistic charts            | 19 of 24            | 0            | 5.8 s  |

Synthetic images, not real X-rays: the method and its limits are in
[ADR 0018](docs/adr/0018-radiografia-con-ia-como-sugerencia.md).

### 3. The mouth in 3D, generated in code

The same events drive a 2D odontogram and a 3D mouth. Teeth are built in
code, so there are no models to download. Red is pending, blue is done. Each
tooth with findings gets a label with what it has, joined to the tooth by a
line that follows it as the mouth turns; hovering a label highlights the tooth,
and clicking it fades the rest, turns the camera to face it and selects it in
the record. The camera bar shows the angle and
has zoom and quick views.

<img src="docs/media/mouth-3d.gif" alt="The 3D mouth with a label per tooth: hovering each label highlights its tooth, clicking tooth 36 fades the rest and turns the camera to face it, then the mouth turns to the right side, the top view, the left side and back to the front while labels of teeth facing away fade" width="860">

<img src="docs/media/record.png" alt="Patient record: the 2D odontogram with the selected tooth, its history, the status and treatment palette and the running quote" width="860">

### 4. The patient sees, signs and pays on their phone

The dentist sends a link by WhatsApp. The patient confirms their birth date,
sees their mouth in 3D and each treatment in plain words with its price,
signs each stage (PDF sealed with PAdES) and pays it with Stripe Checkout.

<table>
  <tr>
    <td width="50%"><img src="docs/media/patient-phone.png" alt="Patient link on a phone: greeting, plan total of $1,540 and buttons to see the plan step by step or sign and pay"></td>
    <td width="50%"><img src="docs/media/patient-phone-dark.png" alt="Patient link on a phone in dark mode: the last treatment, the plan total of $1,540 and the first stage ready to read and sign"></td>
  </tr>
</table>

In the chair, the same plan goes full screen, one treatment at a time:

<img src="docs/media/presentation.png" alt="Full-screen presentation: the 3D mouth with tooth 24 highlighted, step 2 of 5, resin, its explanation and $45" width="860">

### 5. The clinic sees what to follow up

Plan acceptance, money signed and collected per month, and the patients with
a pending plan who have not come back, with a WhatsApp reminder that carries
no clinical data.

<img src="docs/media/dashboard.png" alt="Clinic dashboard in dark mode: monthly indicators with sparklines, an area chart by month and a 96 % plan acceptance gauge" width="860">

<img src="docs/media/clinic-home.png" alt="Clinic home in dark mode: counters of patients to follow up today and the patient list with last visit and plan status" width="860">

## How it is built

```mermaid
flowchart LR
  dentist["Dentist<br/>browser"] --> web
  patient["Patient<br/>phone link"] --> web
  web["Next.js 16<br/>Cloud Run"] -- "/api/v1 proxy" --> api["NestJS 12<br/>Cloud Run"]
  api --> db[("PostgreSQL 17 on Neon<br/>row level security per clinic")]
  api --> claude["Claude<br/>dictation, notes, radiographs"]
  api --> speech["Speech-to-Text"]
  api --> stripe["Stripe Checkout<br/>test mode"]
```

| Layer          | Choice                                                                                |
| -------------- | ------------------------------------------------------------------------------------- |
| Monorepo       | pnpm + Turborepo: `apps/web`, `apps/api`, `packages/shared`, `ui`, `odontogram`       |
| Web            | Next.js 16 (App Router), React 19, next-intl, Motion, three.js, Radix, Recharts       |
| API            | NestJS 12, Prisma 7, Zod schemas shared with the web                                  |
| Data           | PostgreSQL 17 on Neon, findings as events with a projected chart, money in cents      |
| AI             | Claude with structured output and streaming; Google Speech-to-Text for voice          |
| Infrastructure | Cloud Run, Secret Manager, Terraform, keyless deploys from GitHub (Workload Identity) |
| Observability  | OpenTelemetry traces to Cloud Trace, Sentry for errors, logs without clinical data    |

Every decision with alternatives has its record in [docs/adr](docs/adr) (19 so
far), and the [case study](docs/case-study.md) tells the story with the
numbers.

## Security at a glance

- **Clinic isolation twice:** an explicit filter in every query and PostgreSQL
  row level security forced on the tables. The API connects with a role that
  cannot bypass it, read passwords or delete records.
- **Sessions:** short access tokens and single-use refresh tokens rotated
  atomically in SQL; reusing a spent token ends the whole session.
- **Patient link:** an opaque token stored as a hash, in the URL fragment so
  it never reaches server logs, with expiry, revocation, a birth-date check
  and rate limits per IP and per token.
- **In CI:** each OWASP Top 10 and OWASP API Top 10 category has a control and
  a test, mapped in [SECURITY.md](SECURITY.md), plus a secret scan and a
  dependency audit.

## Measured

| What                | Result                                                                  |
| ------------------- | ----------------------------------------------------------------------- |
| Home page LCP       | 0.5 to 0.6 s                                                            |
| 3D on a phone       | about 2.0 s to visible, with CPU slowed 4x and a slow network           |
| 3D weight           | 0 bytes of models, 241 KB gzipped of three.js, loaded only where needed |
| Tests on every push | 117 unit, 87 API tests against PostgreSQL with RLS, 48 browser runs     |

## Run it locally

Requires Node 22+, pnpm 11 and Docker.

```bash
pnpm install
cp .env.example .env     # fill in the values you need
pnpm db:up               # Postgres on 127.0.0.1:5435
pnpm db:migrate          # schema and the API's database login
pnpm db:seed             # fictitious clinics, patients and 12 months of activity
pnpm dev                 # web on :3000, API on :4000
```

Without an Anthropic key the AI features say they are not configured; with
`AI_PROVIDER=fake` they answer with canned proposals for testing.

| Command                                      | What it does                                             |
| -------------------------------------------- | -------------------------------------------------------- |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | Lint (with design token and message checks), types, unit |
| `pnpm test:e2e`                              | API tests against a real PostgreSQL with RLS             |
| `pnpm --filter @dental/web test:e2e`         | Browser flows on phone and desktop (Playwright)          |
| `pnpm --filter @dental/api eval:dictation`   | Dictation eval against the real model (spends tokens)    |
| `pnpm --filter @dental/api eval:radiograph`  | Radiograph eval on synthetic panoramics (spends tokens)  |
| `node apps/web/scripts/capture-media.mjs`    | Regenerates the images and GIFs of this README           |

## Deploy

Infrastructure lives in [infra/](infra/). Pushes to `main` deploy to Cloud
Run once CI passes: images, migrations on Neon, new revisions and a smoke
test. Each pull request gets its own preview with a Neon branch, in a separate
GCP project ([ADR 0017](docs/adr/0017-previews-por-pr-con-identidad-aparte.md)).

## Out of scope on purpose

E-invoicing, inventory, accounting, complex scheduling, AR, generative smile
simulation, a generic chatbot, the WhatsApp Business API and real payment
gateways. The reasons are in [PLAN.md](PLAN.md).
