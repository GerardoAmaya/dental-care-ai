import { describe, expect, it } from 'vitest';
import { buildQuote, updatePricesSchema } from './treatments.js';
import type { Finding } from './findings.js';

const findings: Finding[] = [
  { scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries', status: 'diagnosis' },
  { scope: 'surface', tooth: 21, surface: 'mesial', condition: 'resin', status: 'existing' },
  { scope: 'tooth', tooth: 36, condition: 'root_canal', status: 'planned' },
  { scope: 'tooth', tooth: 46, condition: 'missing', status: 'existing' },
  { scope: 'tooth', tooth: 46, condition: 'implant', status: 'planned' },
  { scope: 'tooth', tooth: 11, condition: 'crown', status: 'done' },
];

describe('buildQuote', () => {
  it('cobra solo lo pendiente y suma en centavos', () => {
    const quote = buildQuote(findings, [
      { treatment: 'resin', priceCents: 4500 },
      { treatment: 'root_canal', priceCents: 18000 },
      { treatment: 'implant', priceCents: 95000 },
    ]);
    expect(quote.items.map((item) => `${item.finding.tooth}:${item.treatment}`)).toEqual([
      '16:resin',
      '36:root_canal',
      '46:implant',
    ]);
    expect(quote.totalCents).toBe(117500);
    expect(quote.missingPrices).toEqual([]);
  });

  it('avisa qué tratamientos no tienen precio en vez de sumar cero', () => {
    const quote = buildQuote(findings, [{ treatment: 'resin', priceCents: 4500 }]);
    expect(quote.missingPrices.sort()).toEqual(['implant', 'root_canal']);
    expect(quote.totalCents).toBe(4500);
  });
});

describe('updatePricesSchema', () => {
  it('rechaza precios negativos, con decimales y tratamientos repetidos', () => {
    expect(updatePricesSchema.safeParse({ items: [{ treatment: 'resin', priceCents: -1 }] }).success).toBe(false);
    expect(updatePricesSchema.safeParse({ items: [{ treatment: 'resin', priceCents: 45.5 }] }).success).toBe(false);
    expect(
      updatePricesSchema.safeParse({
        items: [
          { treatment: 'resin', priceCents: 1 },
          { treatment: 'resin', priceCents: 2 },
        ],
      }).success,
    ).toBe(false);
  });
});
