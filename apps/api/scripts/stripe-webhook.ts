// Registra el webhook de producción en la cuenta de Stripe (solo modo prueba) y
// guarda su secreto en el .env de la raíz como STRIPE_PRODUCTION_WEBHOOK_SECRET, sin
// imprimirlo. Si ya existe un webhook para esa URL, no crea otro.
// Uso: pnpm --filter @dental/api stripe:webhook <url de la API>
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import Stripe from 'stripe';

const envPath = path.resolve(import.meta.dirname, '../../../.env');
process.loadEnvFile(envPath);
const key = process.env.STRIPE_SECRET_KEY;
if (!key?.startsWith('sk_test_')) throw new Error('STRIPE_SECRET_KEY debe ser una llave de prueba (sk_test_)');
const apiUrl = process.argv[2];
if (!apiUrl?.startsWith('https://')) throw new Error('Falta la URL https de la API');
const url = `${apiUrl.replace(/\/$/, '')}/v1/webhooks/stripe`;

const stripe = new Stripe(key);
const existing = (await stripe.webhookEndpoints.list({ limit: 100 })).data.find((endpoint) => endpoint.url === url);
if (existing) {
  console.log(`Ya existe el webhook ${existing.id} para ${url}; su secreto solo se ve al crearlo.`);
  process.exit(/^STRIPE_PRODUCTION_WEBHOOK_SECRET=whsec_/m.test(readFileSync(envPath, 'utf8')) ? 0 : 1);
}
const endpoint = await stripe.webhookEndpoints.create({
  url,
  description: 'Dental Care AI: pago de etapas',
  enabled_events: [
    'checkout.session.completed',
    'checkout.session.async_payment_succeeded',
    'checkout.session.async_payment_failed',
    'checkout.session.expired',
  ],
});
appendFileSync(
  envPath,
  `\n# Webhook de Stripe ${endpoint.id} (stripe:webhook)\nSTRIPE_PRODUCTION_WEBHOOK_SECRET=${endpoint.secret}\n`,
);
console.log(`Webhook ${endpoint.id} creado para ${url}; secreto guardado en .env.`);
