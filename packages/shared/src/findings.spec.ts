import { describe, expect, it } from 'vitest';
import { findingSchema, isPending } from './findings.js';

describe('hallazgos', () => {
  it('acepta una caries en una superficie', () => {
    const parsed = findingSchema.safeParse({
      scope: 'surface',
      tooth: 16,
      surface: 'occlusal',
      condition: 'caries',
      status: 'diagnosis',
    });
    expect(parsed.success).toBe(true);
  });

  it('rechaza una condición de pieza puesta en una superficie', () => {
    const parsed = findingSchema.safeParse({
      scope: 'surface',
      tooth: 16,
      surface: 'occlusal',
      condition: 'crown',
      status: 'planned',
    });
    expect(parsed.success).toBe(false);
  });

  it('rechaza una pieza que no existe', () => {
    const parsed = findingSchema.safeParse({ scope: 'tooth', tooth: 19, condition: 'implant', status: 'planned' });
    expect(parsed.success).toBe(false);
  });

  it('marca como pendiente el diagnóstico y el plan, no lo hecho', () => {
    expect(isPending('diagnosis')).toBe(true);
    expect(isPending('planned')).toBe(true);
    expect(isPending('done')).toBe(false);
    expect(isPending('existing')).toBe(false);
  });
});
