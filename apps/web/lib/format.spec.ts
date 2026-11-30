import { describe, expect, it } from 'vitest';
import { formatMoney } from './format';

describe('formatMoney', () => {
  it('usa la convención de El Salvador en español', () => {
    expect(formatMoney(1540, 'es')).toBe('$1,540');
    expect(formatMoney(45, 'es')).toBe('$45');
  });

  it('usa dólares de Estados Unidos en inglés', () => {
    expect(formatMoney(1540, 'en')).toBe('$1,540');
  });
});
