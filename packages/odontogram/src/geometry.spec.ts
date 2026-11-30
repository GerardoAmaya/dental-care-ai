import { describe, expect, it } from 'vitest';
import { COMPACT, surfacePolygon, toothOrigin, WIDE } from './geometry';

describe('geometría del odontograma', () => {
  it('ubica las 32 piezas en las dos disposiciones, sin repetir posición', () => {
    for (const layout of [WIDE, COMPACT]) {
      const teeth = layout.rows.flatMap((row) => row.teeth);
      expect(new Set(teeth).size).toBe(32);
      const spots = new Set(teeth.map((tooth) => JSON.stringify(toothOrigin(layout, tooth))));
      expect(spots.size).toBe(32);
    }
  });

  it('mesial mira a la línea media y vestibular hacia afuera de la boca', () => {
    // 16 (cuadrante 1): mesial a la derecha. 26 (cuadrante 2): mesial a la izquierda.
    expect(Math.max(...surfacePolygon(16, 'mesial').map(([x]) => x))).toBeGreaterThan(
      Math.max(...surfacePolygon(16, 'distal').map(([x]) => x)),
    );
    expect(Math.min(...surfacePolygon(26, 'mesial').map(([x]) => x))).toBeLessThan(
      Math.min(...surfacePolygon(26, 'distal').map(([x]) => x)),
    );
    // Superior: vestibular arriba. Inferior: vestibular abajo.
    expect(Math.min(...surfacePolygon(16, 'buccal').map(([, y]) => y))).toBe(0);
    expect(Math.max(...surfacePolygon(46, 'buccal').map(([, y]) => y))).toBeGreaterThan(
      Math.max(...surfacePolygon(46, 'lingual').map(([, y]) => y)),
    );
  });
});
