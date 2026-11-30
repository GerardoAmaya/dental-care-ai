import { describe, expect, it } from 'vitest';
import { formatCents, formatMoney, parseDollars } from './format';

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

describe('parseDollars', () => {
  it('convierte lo que escribe una persona a centavos enteros', () => {
    expect(parseDollars('45')).toBe(4500);
    expect(parseDollars('45.5')).toBe(4550);
    expect(parseDollars(' 1,540.25 ')).toBe(154025);
  });

  it('rechaza negativos, texto, tres decimales y más de USD 100,000', () => {
    for (const input of ['-1', 'abc', '45.555', '100000.01', '', '1e3']) expect(parseDollars(input)).toBeNull();
  });
});
