import type { Locale } from '@dental/shared';
import Stripe from 'stripe';

export interface CheckoutInput {
  paymentId: string;
  description: string;
  amountCents: number;
  idempotencyKey: string;
  successUrl: string;
  cancelUrl: string;
  locale: Locale;
}

export interface CheckoutResult {
  ref: string;
  // Página de pago del proveedor; null si quedó pagado en el acto.
  url: string | null;
  paid: boolean;
}

// Lo cobrado según el proveedor: se compara con el monto del pago antes de
// darlo por pagado.
export interface Charged {
  amountCents: number;
  currency: string;
}

export type WebhookOutcome =
  { kind: 'paid'; ref: string; charged: Charged } | { kind: 'expired'; ref: string } | { kind: 'ignored' };

export type ProviderStatus = { kind: 'paid'; charged: Charged } | { kind: 'open' } | { kind: 'expired' };

export class InvalidWebhookError extends Error {}

// Pago detrás de una interfaz (docs/adr/0010): el dominio no sabe de Stripe.
export interface PaymentProvider {
  readonly name: 'stripe' | 'fake';
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  // Cierra un intento abierto para que no quede una segunda forma de pagar.
  // true solo si el proveedor confirma que ya no se puede pagar.
  expire(ref: string): Promise<boolean>;
  // Estado del intento consultado al proveedor: respaldo del webhook cuando el
  // paciente vuelve de pagar (el webhook puede tardar o, en local, no llegar).
  status(ref: string): Promise<ProviderStatus>;
  // Verifica la firma y traduce el evento. Lanza InvalidWebhookError si la
  // firma no es válida.
  parseWebhook(raw: Buffer, signature: string | undefined): Promise<WebhookOutcome>;
}

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

function charged(session: Stripe.Checkout.Session): Charged {
  return { amountCents: session.amount_total ?? -1, currency: (session.currency ?? '').toLowerCase() };
}

// Stripe Checkout en modo prueba: la página de pago es de Stripe, así que la
// tarjeta nunca toca esta app. La configuración rechaza llaves que no sean de
// prueba.
export class StripeProvider implements PaymentProvider {
  readonly name = 'stripe' as const;
  private readonly stripe: Stripe;

  constructor(
    secretKey: string,
    private readonly webhookSecret: string,
  ) {
    this.stripe = new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 20_000 });
  }

  async createCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: 'payment',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'usd',
              unit_amount: input.amountCents,
              product_data: { name: input.description },
            },
          },
        ],
        client_reference_id: input.paymentId,
        metadata: { paymentId: input.paymentId },
        locale: input.locale,
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        // Media hora: un intento viejo no queda abierto para pagar después.
        expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      },
      { idempotencyKey: input.idempotencyKey },
    );
    if (!session.url) throw new Error('Stripe no devolvió la página de pago');
    return { ref: session.id, url: session.url, paid: false };
  }

  async expire(ref: string): Promise<boolean> {
    try {
      await this.stripe.checkout.sessions.expire(ref);
      return true;
    } catch {
      // Si falló, solo vale como cerrado si Stripe dice que ya venció.
      try {
        return (await this.status(ref)).kind === 'expired';
      } catch {
        return false;
      }
    }
  }

  async status(ref: string): Promise<ProviderStatus> {
    const session = await this.stripe.checkout.sessions.retrieve(ref);
    if (session.payment_status === 'paid') return { kind: 'paid', charged: charged(session) };
    return session.status === 'expired' ? { kind: 'expired' } : { kind: 'open' };
  }

  async parseWebhook(raw: Buffer, signature: string | undefined): Promise<WebhookOutcome> {
    if (!signature) throw new InvalidWebhookError();
    let event: Stripe.Event;
    try {
      event = await this.stripe.webhooks.constructEventAsync(raw, signature, this.webhookSecret);
    } catch {
      throw new InvalidWebhookError();
    }
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const session = event.data.object;
      return session.payment_status === 'paid'
        ? { kind: 'paid', ref: session.id, charged: charged(session) }
        : { kind: 'ignored' };
    }
    if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
      return { kind: 'expired', ref: event.data.object.id };
    }
    return { kind: 'ignored' };
  }
}

// Solo pruebas (PAYMENT_PROVIDER=fake, prohibido en producción): cobra en el
// acto, para recorrer el flujo sin red.
export class FakeProvider implements PaymentProvider {
  readonly name = 'fake' as const;

  async createCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    return { ref: `fake_${input.paymentId}`, url: null, paid: true };
  }

  async expire(): Promise<boolean> {
    return true;
  }

  async status(): Promise<ProviderStatus> {
    return { kind: 'open' };
  }

  async parseWebhook(): Promise<WebhookOutcome> {
    throw new InvalidWebhookError();
  }
}
