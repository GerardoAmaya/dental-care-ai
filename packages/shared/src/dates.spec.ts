import { describe, expect, it } from 'vitest';
import { civilDate } from './dates.js';

describe('civilDate', () => {
  it('usa el día de El Salvador, no el de UTC', () => {
    // 1 de diciembre a las 02:00 UTC es todavía 30 de noviembre en El Salvador.
    expect(civilDate(new Date('2026-12-01T02:00:00Z'))).toBe('2026-11-30');
    expect(civilDate(new Date('2026-12-01T07:00:00Z'))).toBe('2026-12-01');
  });
});
