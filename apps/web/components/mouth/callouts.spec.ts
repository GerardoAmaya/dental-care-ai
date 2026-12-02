import type { Finding } from '@dental/shared';
import { describe, expect, it } from 'vitest';
import { buildCallouts, MAX_PER_SIDE, pickShown } from './callouts';

const caries = (tooth: number, surface: 'mesial' | 'distal' | 'occlusal'): Finding => ({
  scope: 'surface',
  tooth,
  surface,
  condition: 'caries',
  status: 'diagnosis',
});

describe('buildCallouts', () => {
  it('agrupa por pieza y junta las caras de una misma condición', () => {
    const [callout] = buildCallouts([caries(16, 'mesial'), caries(16, 'distal')]);
    expect(callout).toEqual({
      tooth: 16,
      status: 'pending',
      side: 'left',
      parts: [{ condition: 'caries', surfaces: ['mesial', 'distal'] }],
    });
  });

  it('pone la derecha del paciente a la izquierda y nombra la cara según la pieza', () => {
    const callouts = buildCallouts([caries(11, 'occlusal'), caries(26, 'mesial'), caries(46, 'distal')]);
    expect(callouts.map((c) => [c.tooth, c.side])).toEqual([
      [26, 'right'],
      [11, 'left'],
      [46, 'left'],
    ]);
    expect(callouts.find((c) => c.tooth === 11)?.parts[0]?.surfaces).toEqual(['incisal']);
  });

  it('con implante no repite que la pieza está ausente', () => {
    const [callout] = buildCallouts([
      { scope: 'tooth', tooth: 46, condition: 'missing', status: 'existing' },
      { scope: 'tooth', tooth: 46, condition: 'implant', status: 'planned' },
    ]);
    expect(callout?.parts.map((part) => part.condition)).toEqual(['implant']);
    expect(callout?.status).toBe('pending');
  });

  it('una pieza solo ausente se marca como ausente, no como pendiente', () => {
    const [callout] = buildCallouts([{ scope: 'tooth', tooth: 38, condition: 'missing', status: 'existing' }]);
    expect(callout?.status).toBe('missing');
  });
});

describe('pickShown', () => {
  it('limita las etiquetas por lado y prioriza la seleccionada y las pendientes', () => {
    const done = [11, 12, 13, 14, 15, 16, 17].map((tooth): Finding => ({
      scope: 'surface',
      tooth,
      surface: 'mesial',
      condition: 'resin',
      status: 'done',
    }));
    const callouts = buildCallouts([...done, caries(18, 'distal')]);
    const shown = pickShown(callouts, 11);
    expect(shown.size).toBe(MAX_PER_SIDE);
    expect(shown.has(11)).toBe(true);
    expect(shown.has(18)).toBe(true);
  });
});
