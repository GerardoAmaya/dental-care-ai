import { z } from 'zod';
import { findingKeySchema } from './chart.js';
import { localeSchema } from './locales.js';
import { priceCentsSchema, quoteItemSchema, treatmentSchema } from './treatments.js';

// Etapas del plan, consentimiento firmado y pago (fase 4, PLAN.md).

export const STAGE_STATUSES = ['proposed', 'accepted', 'paid', 'withdrawn'] as const;
export const stageStatusSchema = z.enum(STAGE_STATUSES);
export type StageStatus = z.infer<typeof stageStatusSchema>;

export const MAX_STAGES = 20;
export const MAX_ITEMS_PER_STAGE = 32;

export const planItemSchema = z.object({
  id: z.uuid(),
  key: findingKeySchema,
  treatment: treatmentSchema,
  // Precio del momento en que se armó la etapa.
  priceCents: priceCentsSchema,
  // El hallazgo ya figura como realizado en el odontograma.
  done: z.boolean(),
});
export type PlanItem = z.infer<typeof planItemSchema>;

export const consentSummarySchema = z.object({
  signerName: z.string(),
  signedAt: z.iso.datetime({ offset: true }),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type ConsentSummary = z.infer<typeof consentSummarySchema>;

export const planStageSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  position: z.number().int(),
  status: stageStatusSchema,
  items: z.array(planItemSchema),
  totalCents: z.number().int().nonnegative(),
  consent: consentSummarySchema.nullable(),
  // Todos sus tratamientos figuran como realizados.
  done: z.boolean(),
});
export type PlanStage = z.infer<typeof planStageSchema>;

// Lo que ve la clínica: las etapas y lo pendiente que aún no está en ninguna.
export const treatmentPlanSchema = z.object({
  stages: z.array(planStageSchema),
  unassigned: z.array(quoteItemSchema),
  // Cobro en línea disponible (hay proveedor de pago configurado).
  payments: z.boolean(),
});
export type TreatmentPlan = z.infer<typeof treatmentPlanSchema>;

export const createStageSchema = z.object({
  name: z.string().trim().min(1).max(60),
  // Llaves de los ítems del presupuesto (keyString) que entran a la etapa.
  keys: z.array(z.string().max(40)).min(1).max(MAX_ITEMS_PER_STAGE),
});
export type CreateStage = z.infer<typeof createStageSchema>;

// Firma en el celular: nombre escrito, trazo en PNG y aceptación explícita.
export const MAX_SIGNATURE_BYTES = 150_000;
export const signConsentSchema = z.object({
  signerName: z.string().trim().min(2).max(120),
  // data:image/png;base64,...
  signature: z
    .string()
    .max(Math.ceil((MAX_SIGNATURE_BYTES * 4) / 3) + 32)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/),
  accept: z.literal(true),
  locale: localeSchema,
});
export type SignConsent = z.infer<typeof signConsentSchema>;

export const checkoutRequestSchema = z.object({
  // Lo genera el navegador por intento: repetir la petición no crea otro cobro.
  idempotencyKey: z.uuid(),
  locale: localeSchema,
});
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;

export const checkoutSchema = z.object({
  // Página de pago del proveedor; null si el pago ya quedó hecho (proveedor de
  // pruebas o etapa ya pagada).
  url: z.url().nullable(),
});
export type Checkout = z.infer<typeof checkoutSchema>;

// Lo que ve el paciente: sus etapas, sin datos internos.
export const patientPlanSchema = z.object({
  stages: z.array(planStageSchema),
  payments: z.boolean(),
});
export type PatientPlan = z.infer<typeof patientPlanSchema>;
