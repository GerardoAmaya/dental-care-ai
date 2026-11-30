import { describe, expect, it } from 'vitest';
import { TOOTH_NUMBERS, isAnterior, isUpper, surfaceName, toothNumberSchema } from './fdi.js';

describe('catálogo FDI', () => {
  it('tiene 32 piezas únicas, de 11 a 48', () => {
    expect(TOOTH_NUMBERS).toHaveLength(32);
    expect(new Set(TOOTH_NUMBERS).size).toBe(32);
    expect(Math.min(...TOOTH_NUMBERS)).toBe(11);
    expect(Math.max(...TOOTH_NUMBERS)).toBe(48);
  });

  it('se lee en el orden del odontograma', () => {
    expect(TOOTH_NUMBERS.slice(0, 3)).toEqual([18, 17, 16]);
    expect(TOOTH_NUMBERS.slice(7, 9)).toEqual([11, 21]);
    expect(TOOTH_NUMBERS.slice(16, 18)).toEqual([48, 47]);
    expect(TOOTH_NUMBERS.at(-1)).toBe(38);
  });

  it('rechaza números que no son piezas', () => {
    for (const value of [10, 19, 20, 29, 50, 51, 0, -11, 11.5]) {
      expect(toothNumberSchema.safeParse(value).success).toBe(false);
    }
    expect(toothNumberSchema.safeParse(36).success).toBe(true);
  });

  it('distingue arcada y sector', () => {
    expect(isUpper(16)).toBe(true);
    expect(isUpper(36)).toBe(false);
    expect(isAnterior(13)).toBe(true);
    expect(isAnterior(14)).toBe(false);
  });

  it('nombra la superficie según la pieza', () => {
    expect(surfaceName(11, 'occlusal')).toBe('incisal');
    expect(surfaceName(16, 'occlusal')).toBe('occlusal');
    expect(surfaceName(21, 'lingual')).toBe('palatal');
    expect(surfaceName(31, 'lingual')).toBe('lingual');
    expect(surfaceName(46, 'mesial')).toBe('mesial');
  });
});
