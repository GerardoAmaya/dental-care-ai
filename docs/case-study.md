# Dental Care AI: case study

A consultation becomes a treatment plan the patient understands, signs and
pays for from their phone. Portfolio project built to production standards;
every patient in it is fictitious.

**Live demo:** https://web-548809583346.us-east1.run.app (tap "Probar la
demo"). Payments run in Stripe test mode: card `4242 4242 4242 4242`.

## The problem

In a small dental clinic the plan lives in the dentist's head and on a paper
chart. The patient leaves with a number and a vague idea of what it pays for,
which is why plans get postponed. The clinic, in turn, has no view of how many
plans get accepted or how much accepted work is still undone.

The product answers three questions:

1. **For the dentist:** how do I record findings quickly, in the chair,
   without typing into forms?
2. **For the patient:** what exactly is wrong with my mouth, what does each
   treatment cost, and can I agree to it one step at a time?
3. **For the clinic owner:** how many plans are accepted, how much money is
   waiting in accepted but unfinished work, and who should I call?

## What was built

| Area             | What it does                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------- |
| Chart            | FDI odontogram in SVG, keyboard-first (arrows, 1 to 5 for surfaces, letters for conditions), undo as an event |
| 3D viewer        | The same findings in 3D (clinical, today, after the plan), generated in code, with a 2D fallback              |
| AI dictation     | Voice or text to findings with Claude, streamed live; the dentist unchecks what does not apply                |
| Clinical note    | An AI draft written from the chart (not the audio), edited and saved as append-only versions                  |
| Patient link     | A WhatsApp link to the patient's mouth in 3D, every treatment explained in plain words with its price         |
| Consent and pay  | Stages the patient signs on the phone (PDF sealed with PAdES) and pays through Stripe Checkout                |
| Timeline         | A slider through visits, two visits side by side, and each tooth's history                                    |
| Clinic dashboard | Plan acceptance, money accepted but not done, and patients to remind with a one-tap WhatsApp message          |

## Decisions and the alternatives left out

Each decision with real alternatives has its ADR in [docs/adr](adr). The
ones that shaped the product:

- **Findings are immutable events, the chart is a projection**
  ([0002](adr/0002-hallazgos-como-eventos.md), [0012](adr/0012-eventos-y-proyeccion-del-odontograma.md)).
  A trigger refuses UPDATE and DELETE even for the table owner. The timeline
  folds the same events up to each visit: no snapshot tables that could drift.
  Rejected: a mutable `findings` table with an audit log on the side.
- **Clinic isolation in the database, not only in the API**
  ([0003](adr/0003-rls-con-prisma.md)). Row level security is forced on every
  clinic table and the API connects with a role that cannot bypass it, so a
  missing `where` returns nothing instead of another clinic's records. The
  Stripe webhook and the patient link use their own narrow policies.
- **The AI proposes, the dentist confirms**
  ([0009](adr/0009-dictado-sin-cola.md), [0015](adr/0015-dictado-con-salida-estructurada.md)).
  The dictation endpoint never writes; it streams proposals that the browser
  sends back as a normal batch, tagged `dictation`, only with what the dentist
  kept. Structured output is checked again against the FDI catalog; anything
  ambiguous lands in "not understood". Rejected: free text plus regular
  expressions, and a background queue (the dentist waits in the chair).
- **3D teeth generated in code** ([0014](adr/0014-piezas-3d-generadas-por-codigo.md)).
  Rounded boxes whose six face groups are the five clinical surfaces plus the
  root side. Zero model files to license, cut or download. Rejected: licensed
  GLB models per tooth.
- **Own PAdES seal with the consent stored in PostgreSQL**
  ([0008](adr/0008-firma-pades-propia.md), [0016](adr/0016-consentimiento-en-postgres.md)).
  The PDF, its SHA-256 and the stage change commit in one transaction under
  the same RLS rule. Rejected: a commercial e-signature API (watermarks on free
  tiers) and Cloud Storage (a second isolation model and no shared
  transaction).
- **Stripe test mode behind a `PaymentProvider` interface**
  ([0010](adr/0010-stripe-unico-adaptador-de-pago.md)). Checkout is hosted by
  Stripe, so card data never touches the app. A stage is paid once (unique
  partial index), each attempt is idempotent, and a payment only counts when
  the signed webhook, or a direct lookup when the patient returns, reports
  exactly the stage amount in USD. Rejected: Wompi, which requires a merchant
  account with a local bank.
- **Money in integer cents** ([0013](adr/0013-dinero-en-centavos.md)) and a
  price snapshot per stage: changing the price list later does not change
  what the patient signed.
- **WhatsApp through `wa.me` links** ([0007](adr/0007-whatsapp-con-links-wa-me.md)):
  no Business API, and no clinical data in the message.

## Measured results

| What                                                                         | Result                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dictation accuracy (12 dictations, two out of catalog, one prompt injection) | 12 of 12 exact, precision and recall 100 %, median 2.1 s, first proposal in 1.3 to 2.3 s                                                                                                                                    |
| Radiograph reading (synthetic panoramics, realistic charts)                  | Hard tier: 19 of 24 hidden caries found, right surface on all 19. Easy tier: 24 of 24. Zero false alarms, median 5.6 to 5.8 s ([ADR 0018](adr/0018-radiografia-con-ia-como-sugerencia.md)); synthetic, not real radiographs |
| 3D weight                                                                    | 0 bytes of models; 241 KB gzipped of three.js and React Three Fiber, loaded only where the viewer is                                                                                                                        |
| 3D visible on a phone                                                        | about 2.0 s from opening the record, with CPU slowed 4x and a slow network                                                                                                                                                  |
| Home page LCP                                                                | 0.5 to 0.6 s                                                                                                                                                                                                                |
| All JavaScript, gzipped                                                      | 555 KB across the whole site                                                                                                                                                                                                |
| Tests on every push                                                          | 101 unit, 87 API (against PostgreSQL with RLS), 42 browser runs (21 flows on phone and desktop)                                                                                                                             |
| Security in CI                                                               | Secret scan, dependency audit (fails on moderate), OWASP mapping in [SECURITY.md](../SECURITY.md)                                                                                                                           |

The dictation eval is not independent for one case: the sealant rule in the
prompt came from its only miss. New cases come before the next prompt change.

## Security

Every OWASP Top 10 and OWASP API Top 10 category maps to a control and a test
in [SECURITY.md](../SECURITY.md). Highlights:

- Short access tokens and single-use refresh tokens rotated atomically in SQL;
  reusing a spent token ends the whole session.
- Cross-clinic access (BOLA) tested at the API and directly in the database
  with the API's role.
- The patient link token travels in the URL fragment, so it never reaches
  server logs or the Referer; birth-date verification locks after five misses.
- Append-only events, notes, consents and plan items, enforced by triggers.
- No patient identifiers are sent to the model; logs never carry clinical
  text, audio or secrets.
- An independent review of the AI, consent and payment code found no critical
  issue and one high: a tiny PNG declaring 8000×8000 pixels made the PDF step
  allocate 600 MB. Signatures are now validated from the PNG header before
  decoding; that and the six lower findings are fixed and tested (SECURITY.md).

## What is left on purpose

Out of scope and said so in the README: e-invoicing, inventory, accounting,
complex scheduling, AR, generative smile simulation, a generic chatbot, the
WhatsApp Business API and real payment gateways. Known limits: rate limits
live in memory per instance, the demo certificate is self-signed (legal
validity needs an accredited provider), and real-phone testing of audio
recording is still pending.
