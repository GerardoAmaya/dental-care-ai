import { z } from 'zod';
import { pendingFindings, keyOf, keyString } from './chart.js';
import { findingSchema, type Finding } from './findings.js';

// Catálogo de tratamientos. El código es estable; el nombre que se muestra
// vive en los mensajes de la web y el precio, en la lista de cada clínica.
export const TREATMENTS = ['resin', 'sealant', 'root_canal', 'crown', 'extraction', 'implant'] as const;
export const treatmentSchema = z.enum(TREATMENTS);
export type Treatment = z.infer<typeof treatmentSchema>;

// Qué tratamiento resuelve cada condición pendiente. "Ausente" no tiene
// tratamiento propio: el implante se registra como su propio hallazgo.
const TREATMENT_FOR: Record<Finding['condition'], Treatment | null> = {
  caries: 'resin',
  resin: 'resin',
  sealant: 'sealant',
  root_canal: 'root_canal',
  crown: 'crown',
  extraction: 'extraction',
  implant: 'implant',
  missing: null,
};

export function treatmentFor(finding: Finding): Treatment | null {
  return TREATMENT_FOR[finding.condition];
}

// Dinero en centavos enteros (docs/adr/0013): sin decimales binarios ni
// redondeos acumulados. Tope de USD 100 000 por tratamiento.
export const priceCentsSchema = z.number().int().min(0).max(10_000_000);

export const priceListSchema = z.object({
  currency: z.literal('USD'),
  items: z.array(z.object({ treatment: treatmentSchema, priceCents: priceCentsSchema })),
});
export type PriceList = z.infer<typeof priceListSchema>;

export const updatePricesSchema = z.object({
  items: z
    .array(z.object({ treatment: treatmentSchema, priceCents: priceCentsSchema }))
    .min(1)
    .max(TREATMENTS.length)
    .refine((items) => new Set(items.map((item) => item.treatment)).size === items.length, {
      message: 'duplicate_treatment',
    }),
});
export type UpdatePrices = z.infer<typeof updatePricesSchema>;

export const quoteItemSchema = z.object({
  key: z.string(),
  finding: findingSchema,
  treatment: treatmentSchema,
  priceCents: priceCentsSchema.nullable(),
});
export type QuoteItem = z.infer<typeof quoteItemSchema>;

// Tratamientos sin precio en la lista de la clínica: el total los omite y la
// interfaz lo dice, en vez de sumar cero en silencio.
export const quoteSchema = z.object({
  items: z.array(quoteItemSchema),
  totalCents: z.number().int().nonnegative(),
  missingPrices: z.array(treatmentSchema),
});
export type Quote = z.infer<typeof quoteSchema>;

// Presupuesto a partir de los hallazgos pendientes y la lista de precios.
// Cada hallazgo pendiente con tratamiento produce un ítem.
export function buildQuote(findings: readonly Finding[], prices: PriceList['items']): Quote {
  const priceOf = new Map(prices.map((item) => [item.treatment, item.priceCents]));
  const items: QuoteItem[] = [];
  for (const finding of pendingFindings(findings)) {
    const treatment = treatmentFor(finding);
    if (!treatment) continue;
    items.push({ key: keyString(keyOf(finding)), finding, treatment, priceCents: priceOf.get(treatment) ?? null });
  }
  const missing = [...new Set(items.filter((item) => item.priceCents === null).map((item) => item.treatment))];
  const totalCents = items.reduce((sum, item) => sum + (item.priceCents ?? 0), 0);
  return { items, totalCents, missingPrices: missing };
}
