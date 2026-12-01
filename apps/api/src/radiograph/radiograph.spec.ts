import type { Finding, Proposal } from '@dental/shared';
import { describe, expect, it } from 'vitest';
import { scoreCaries } from './analysis.js';
import { imageType } from './radiograph.service.js';
import { pickHidden, seededRandom, syntheticRadiograph } from './synthetic.js';

const chart: Finding[] = [
  { scope: 'tooth', tooth: 36, condition: 'crown', status: 'existing' },
  { scope: 'tooth', tooth: 46, condition: 'missing', status: 'existing' },
  { scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries', status: 'diagnosis' },
];

const caries = (tooth: number, surface: 'occlusal' | 'mesial' | 'distal'): Proposal => ({
  finding: { scope: 'surface', tooth, surface, condition: 'caries', status: 'diagnosis' },
  kind: 'new',
  previous: null,
  quote: '',
});

describe('panorámica sintética', () => {
  it('es reproducible con la misma semilla y produce un PNG válido', () => {
    const first = syntheticRadiograph(chart, 42, 'hard');
    const second = syntheticRadiograph(chart, 42, 'hard');
    expect(first.hidden).toEqual(second.hidden);
    expect(first.png.equals(second.png)).toBe(true);
    expect(imageType(first.png)).toBe('image/png');
  });

  it('no esconde caries en piezas ausentes, con corona ni en superficies ya registradas', () => {
    for (let seed = 1; seed <= 200; seed++) {
      for (const item of pickHidden(chart, seededRandom(seed))) {
        expect([36, 46]).not.toContain(item.tooth);
        expect(item.tooth === 16 && item.surface === 'occlusal').toBe(false);
      }
    }
  });

  it('no dibuja lo planeado: una corona planeada todavía no existe', async () => {
    const { visibleFindings } = await import('./synthetic.js');
    const planned: Finding[] = [{ scope: 'tooth', tooth: 26, condition: 'crown', status: 'planned' }];
    expect(visibleFindings(planned)).toEqual([]);
    expect(syntheticRadiograph(planned, 3).png.equals(syntheticRadiograph([], 3).png)).toBe(true);
  });
});

describe('calificación', () => {
  it('cuenta encontradas, superficie correcta y falsas alarmas', () => {
    const hidden = [
      { tooth: 17, surface: 'distal' as const },
      { tooth: 45, surface: 'occlusal' as const },
    ];
    const score = scoreCaries(
      hidden,
      [caries(17, 'distal'), caries(45, 'mesial'), caries(22, 'occlusal'), caries(16, 'occlusal')],
      chart,
    );
    // La 16 ya tenía caries registrada: no cuenta como falsa alarma.
    expect(score).toEqual({ hidden: 2, found: 2, surfaceCorrect: 1, falseAlarms: 1 });
  });
});

describe('validación de la imagen', () => {
  it('acepta PNG y JPEG por sus bytes y rechaza lo demás o lo enorme', () => {
    const bomb = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bomb, 0);
    bomb.write('IHDR', 12, 'latin1');
    bomb.writeUInt32BE(50_000, 16);
    bomb.writeUInt32BE(50_000, 20);
    expect(imageType(bomb)).toBeNull();
    expect(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]))).toBe('image/jpeg');
    expect(imageType(Buffer.from('GIF89a......'))).toBeNull();
  });
});
