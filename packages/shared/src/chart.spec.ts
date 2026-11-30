import { describe, expect, it } from 'vitest';
import { findingOpSchema, foldFindings, inverseOf, keyString, recordFindingsSchema, type FindingOp } from './chart.js';
import type { Finding } from './findings.js';

const caries16: Finding = {
  scope: 'surface',
  tooth: 16,
  surface: 'occlusal',
  condition: 'caries',
  status: 'diagnosis',
};
const resin16: Finding = { scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'resin', status: 'done' };
const crown36: Finding = { scope: 'tooth', tooth: 36, condition: 'crown', status: 'planned' };

describe('foldFindings', () => {
  it('registra, cambia de estado y quita hallazgos en orden', () => {
    const ops: FindingOp[] = [
      { op: 'record', finding: caries16 },
      { op: 'record', finding: crown36 },
      { op: 'record', finding: { ...crown36, status: 'done' } },
      { op: 'record', finding: resin16 },
      { op: 'remove', key: { scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries' } },
    ];
    expect(foldFindings(ops)).toEqual([resin16, { ...crown36, status: 'done' }]);
  });

  it('quitar lo que no existe no cambia nada (reintentos seguros)', () => {
    expect(foldFindings([{ op: 'remove', key: { scope: 'tooth', tooth: 11, condition: 'missing' } }])).toEqual([]);
  });

  it('una superficie puede tener varias condiciones a la vez', () => {
    expect(
      foldFindings([
        { op: 'record', finding: caries16 },
        { op: 'record', finding: resin16 },
      ]),
    ).toHaveLength(2);
  });

  it('ordena por pieza FDI', () => {
    const state = foldFindings([
      { op: 'record', finding: crown36 },
      { op: 'record', finding: caries16 },
    ]);
    expect(state.map((finding) => finding.tooth)).toEqual([16, 36]);
  });
});

describe('inverseOf', () => {
  it('deshacer un registro nuevo lo quita', () => {
    const op: FindingOp = { op: 'record', finding: caries16 };
    expect(foldFindings([op, inverseOf(op, [])])).toEqual([]);
  });

  it('deshacer un cambio de estado devuelve el estado anterior', () => {
    const before = foldFindings([{ op: 'record', finding: crown36 }]);
    const op: FindingOp = { op: 'record', finding: { ...crown36, status: 'done' } };
    const after = foldFindings([{ op: 'record', finding: crown36 }, op, inverseOf(op, before)]);
    expect(after).toEqual([crown36]);
  });

  it('deshacer una baja vuelve a registrar el hallazgo', () => {
    const before = foldFindings([{ op: 'record', finding: caries16 }]);
    const op: FindingOp = {
      op: 'remove',
      key: { scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries' },
    };
    expect(foldFindings([{ op: 'record', finding: caries16 }, op, inverseOf(op, before)])).toEqual([caries16]);
  });
});

describe('validación de operaciones', () => {
  it('rechaza una condición de pieza en una superficie y piezas que no existen', () => {
    expect(findingOpSchema.safeParse({ op: 'record', finding: { ...caries16, condition: 'crown' } }).success).toBe(
      false,
    );
    expect(
      findingOpSchema.safeParse({ op: 'remove', key: { scope: 'tooth', tooth: 19, condition: 'missing' } }).success,
    ).toBe(false);
  });

  it('limita el tamaño del lote', () => {
    const ops = Array.from({ length: 65 }, () => ({ op: 'record', finding: caries16 }));
    const batch = {
      visitId: '00000000-0000-4000-8000-000000000001',
      batchId: '00000000-0000-4000-8000-000000000002',
      ops,
    };
    expect(recordFindingsSchema.safeParse(batch).success).toBe(false);
  });

  it('la llave distingue superficie y pieza completa', () => {
    expect(keyString({ scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries' })).toBe(
      '16:occlusal:caries',
    );
    expect(keyString({ scope: 'tooth', tooth: 36, condition: 'crown' })).toBe('36:-:crown');
  });
});
