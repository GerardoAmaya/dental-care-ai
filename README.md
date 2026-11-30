# Dental Care AI

Software for dental clinics that turns a consultation into a treatment plan the
patient understands, signs and pays for from their phone.

> Portfolio project built to production standards. All patient data is
> fictitious. Interface in Spanish and English.

**Live demo:** https://web-548809583346.us-east1.run.app (tap "Probar la demo";
all data is fictitious). Payments run in Stripe test mode: pay with card
`4242 4242 4242 4242`, any future date and any CVC.

**Status:** phases 0 to 3 deployed on Cloud Run with Neon: foundations,
clinical core (events, 2D chart, quotes), 3D viewer with the secure patient
link and presentation mode, AI dictation with the clinical note, and staged
consent: the patient signs each stage on their phone (PDF sealed with PAdES)
and pays it through Stripe Checkout in test mode, plus a visit timeline with
side-by-side comparison and a clinic dashboard. Next: closing audit and case
study. See [PLAN.md](PLAN.md).

## What it does

- **2D + 3D odontogram:** the dentist charts findings in 2D; the 3D view is
  generated from the same state.
- **AI dictation:** voice or text to findings with Claude (structured output,
  streamed live), validated against the FDI catalog; the dentist unchecks what
  does not apply before anything reaches the chart, then edits an AI draft of
  the clinical note. Measured on 12 test dictations: 12 exact, median 2.1 s
  ([ADR 0015](docs/adr/0015-dictado-con-salida-estructurada.md)).
- **Patient link:** the patient sees their mouth in 3D, each treatment
  explained in plain language with its price.
- **Staged consent and payment:** accept, sign and pay stage by stage.
- **Timeline and clinic dashboard:** how the mouth evolved, plan acceptance
  and money pending.

Out of scope on purpose: e-invoicing, inventory, accounting, complex
scheduling, AR, generative smile simulation, generic chatbot, WhatsApp
Business API and real payment gateways.

## Stack

pnpm + Turborepo monorepo: Next.js 16 (`apps/web`), NestJS 12 + Prisma 7
(`apps/api`), shared Zod schemas and FDI catalog (`packages/shared`), design
tokens (`packages/ui`). PostgreSQL on Neon with row level security, Cloud Run,
Terraform.

Architecture decisions: [docs/adr](docs/adr). Security controls, the test that
covers each OWASP category and the pentest findings: [SECURITY.md](SECURITY.md).

## Security at a glance

- Each clinic's data is isolated twice: an explicit filter in the API and
  PostgreSQL row level security forced on the tables. The API connects with a
  role that cannot read passwords or tokens and cannot delete records.
- Short access tokens and single-use refresh tokens rotated atomically in SQL;
  reusing a spent token ends the whole session.
- Every push runs API tests for cross-clinic access (BOLA), token reuse and
  rate limits, browser tests on phone and desktop, a secret scan and a
  dependency audit.

## Deploy

Infrastructure lives in [infra/](infra/) (Terraform for Cloud Run, Secret
Manager and keyless GitHub deploys). Pushes to `main` deploy automatically once
CI passes.

## Run it locally

Requires Node 22+, pnpm 11 and Docker.

```bash
pnpm install
cp .env.example .env     # fill in the values you need
pnpm db:up               # Postgres on 127.0.0.1:5435
pnpm dev                 # web on :3000, API on :4000
```

| Command                                    | What it does                                          |
| ------------------------------------------ | ----------------------------------------------------- |
| `pnpm build`                               | Build every package                                   |
| `pnpm lint`                                | Lint, design tokens and message checks                |
| `pnpm typecheck`                           | Strict TypeScript everywhere                          |
| `pnpm test`                                | Unit and API tests                                    |
| `pnpm --filter @dental/api eval:dictation` | Dictation eval against the real model (spends tokens) |
