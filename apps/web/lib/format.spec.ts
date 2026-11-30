import { describe, expect, it } from 'vitest';
import { formatCents, formatMoney } from './format';

describe('formatMoney', () => {
  it('usa la convención de El Salvador en español', () => {
    expect(formatMoney(1540, 'es')).toBe('$1,540');
    expect(formatMoney(45, 'es')).toBe('$45');
  });

  it('usa dólares de Estados Unidos en inglés', () => {
    expect(formatMoney(1540, 'en')).toBe('$1,540');
  });
});

describe('formatCents', () => {
  it('muestra centavos solo cuando los hay', () => {
    expect(formatCents(154000, 'es')).toBe('$1,540');
    expect(formatCents(4550, 'es')).toBe('$45.50');
  });
});
