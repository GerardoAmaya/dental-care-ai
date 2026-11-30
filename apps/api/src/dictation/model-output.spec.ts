import type { Finding } from '@dental/shared';
import { describe, expect, it } from 'vitest';
import { interpretByRules } from './fake-model.js';
import { FindingsScanner, finalProposals, toProposal, type ModelItem } from './model-output.js';

const item = (overrides: Partial<ModelItem>): ModelItem => ({
  tooth: 16,
  surface: 'occlusal',
  condition: 'caries',
  status: 'diagnosis',
  quote: 'caries oclusal en la 16',
  ...overrides,
});

describe('FindingsScanner', () => {
  const json = JSON.stringify({
    findings: [item({}), item({ tooth: 26, quote: 'una "cita" con } y {' })],
    unrecognized: ['algo'],
  });

  it('entrega cada objeto en cuanto se cierra, aunque llegue en pedazos', () => {
    const scanner = new FindingsScanner();
    const found: unknown[] = [];
    for (let index = 0; index < json.length; index += 7) found.push(...scanner.push(json.slice(index, index + 7)));
    expect(found).toHaveLength(2);
    expect((found[1] as ModelItem).quote).toBe('una "cita" con } y {');
  });

  it('no entrega nada fuera del arreglo de hallazgos', () => {
    const scanner = new FindingsScanner();
    expect(scanner.push('{"findings":[],"unrecognized":["{\\"tooth\\":1}"]}')).toEqual([]);
  });
});

describe('propuestas', () => {
  const current: Finding[] = [
    { scope: 'surface', tooth: 24, surface: 'occlusal', condition: 'resin', status: 'planned' },
  ];

  it('rechaza lo que no cumple el dominio', () => {
    expect(toProposal(item({ tooth: 19 }), [])).toBe('invalid');
    expect(toProposal(item({ condition: 'crown' }), [])).toBe('invalid');
    expect(toProposal(item({ surface: 'none' }), [])).toBe('invalid');
  });

  it('distingue lo nuevo, el cambio de estado y lo que ya estaba igual', () => {
    expect(toProposal(item({}), current)).toMatchObject({ kind: 'new', previous: null });
    expect(toProposal(item({ tooth: 24, condition: 'resin', status: 'done' }), current)).toMatchObject({
      kind: 'change',
      previous: 'planned',
    });
    expect(toProposal(item({ tooth: 24, condition: 'resin', status: 'planned' }), current)).toBe('unchanged');
  });

  it('una propuesta por llave (gana la última) y lo inválido queda como no reconocido', () => {
    const result = finalProposals(
      {
        findings: [item({}), item({ status: 'planned' }), item({ tooth: 99, quote: 'la 99' })],
        unrecognized: ['  ', 'caries en la 21'],
      },
      [],
    );
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]!.finding.status).toBe('planned');
    expect(result.unrecognized).toEqual(['la 99', 'caries en la 21']);
  });
});

describe('intérprete de pruebas', () => {
  it('entiende frases simples y deja lo demás como no reconocido', () => {
    const output = interpretByRules('Caries oclusal y distal en la 16. Se realizó la endodoncia de la 36. Hola.');
    expect(output.findings.map((f) => `${f.tooth}:${f.surface}:${f.condition}:${f.status}`)).toEqual([
      '16:occlusal:caries:diagnosis',
      '16:distal:caries:diagnosis',
      '36:none:root_canal:done',
    ]);
    expect(output.unrecognized).toEqual(['Hola']);
  });
});
