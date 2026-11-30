import type { Finding } from '@dental/shared';
import { describe, expect, it } from 'vitest';
import { basis, findingsForView, placeTeeth } from './arch';

const byTooth = new Map(placeTeeth().map((placement) => [placement.tooth, placement]));

describe('arcadas 3D', () => {
  it('ubica 32 piezas sin superponer centros', () => {
    expect(byTooth.size).toBe(32);
    const spots = new Set([...byTooth.values()].map((p) => p.position.map((v) => v.toFixed(2)).join(',')));
    expect(spots.size).toBe(32);
  });

  it('la derecha del paciente queda a la izquierda de la pantalla, como en el 2D', () => {
    expect(byTooth.get(16)!.position[0]).toBeLessThan(0);
    expect(byTooth.get(26)!.position[0]).toBeGreaterThan(0);
    expect(byTooth.get(46)!.position[0]).toBeLessThan(0);
  });

  it('mesial apunta a la línea media y vestibular hacia afuera', () => {
    for (const tooth of [16, 26, 36, 46]) {
      const p = byTooth.get(tooth)!;
      // Desde la pieza, avanzar en mesial acerca a x = 0.
      expect(Math.abs(p.position[0] + p.mesial[0])).toBeLessThan(Math.abs(p.position[0]));
      // Vestibular mira hacia el frente y hacia el lado de la pieza.
      expect(p.buccal[2]).toBeGreaterThan(0);
      expect(Math.sign(p.buccal[0])).toBe(Math.sign(p.position[0]));
    }
  });

  it('las caras oclusales de las dos arcadas se miran', () => {
    expect(byTooth.get(11)!.occlusal[1]).toBe(-1);
    expect(byTooth.get(41)!.occlusal[1]).toBe(1);
  });

  it('cada base es una rotación pura (mano derecha)', () => {
    for (const placement of byTooth.values()) {
      const { x, y, z } = basis(placement);
      const cross = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
      expect(cross[0]! * z[0] + cross[1]! * z[1] + cross[2]! * z[2]).toBeGreaterThan(0.99);
    }
  });
});

describe('vistas', () => {
  const findings: Finding[] = [
    { scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries', status: 'diagnosis' },
    { scope: 'tooth', tooth: 36, condition: 'crown', status: 'planned' },
    { scope: 'tooth', tooth: 46, condition: 'missing', status: 'existing' },
    { scope: 'tooth', tooth: 46, condition: 'implant', status: 'planned' },
  ];

  it('hoy: lo planeado todavía no existe', () => {
    expect(findingsForView(findings, 'today').map((f) => f.condition)).toEqual(['caries', 'missing']);
  });

  it('después: la caries queda en resina, la corona puesta y el implante ocupa la pieza ausente', () => {
    const after = findingsForView(findings, 'after');
    expect(after).toContainEqual({
      scope: 'surface',
      tooth: 16,
      surface: 'occlusal',
      condition: 'resin',
      status: 'done',
    });
    expect(after).toContainEqual({ scope: 'tooth', tooth: 36, condition: 'crown', status: 'done' });
    expect(after.some((f) => f.tooth === 46 && f.condition === 'missing')).toBe(false);
    expect(after).toContainEqual({ scope: 'tooth', tooth: 46, condition: 'implant', status: 'done' });
  });
});
