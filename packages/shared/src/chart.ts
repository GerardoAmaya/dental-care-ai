import { z } from 'zod';
import { surfaceSchema, toothNumberSchema } from './fdi.js';
import { findingSchema, isPending, surfaceConditionSchema, toothConditionSchema, type Finding } from './findings.js';

// Odontograma como eventos (docs/adr/0002 y 0012). Cada cambio es una operación:
// registrar un hallazgo (o cambiar su estado) o quitarlo. El estado de la boca
// en cualquier momento es el plegado de las operaciones hasta ese momento.

// Llave de un hallazgo: pieza, superficie (o ninguna si es de pieza completa) y
// condición. Una superficie puede tener más de una condición (por ejemplo,
// resina existente y caries nueva junto a ella).
export const findingKeySchema = z.discriminatedUnion('scope', [
  z.object({
    scope: z.literal('surface'),
    tooth: toothNumberSchema,
    surface: surfaceSchema,
    condition: surfaceConditionSchema,
  }),
  z.object({ scope: z.literal('tooth'), tooth: toothNumberSchema, condition: toothConditionSchema }),
]);
export type FindingKey = z.infer<typeof findingKeySchema>;

export const findingOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('record'), finding: findingSchema }),
  z.object({ op: z.literal('remove'), key: findingKeySchema }),
]);
export type FindingOp = z.infer<typeof findingOpSchema>;

export function keyOf(finding: Finding | FindingKey): FindingKey {
  return finding.scope === 'surface'
    ? { scope: 'surface', tooth: finding.tooth, surface: finding.surface, condition: finding.condition }
    : { scope: 'tooth', tooth: finding.tooth, condition: finding.condition };
}

// Texto estable de una llave, para mapas y para la columna de la proyección.
export function keyString(key: FindingKey): string {
  return key.scope === 'surface' ? `${key.tooth}:${key.surface}:${key.condition}` : `${key.tooth}:-:${key.condition}`;
}

// Pliega operaciones en estado. Quitar algo que no existe no hace nada: así
// reintentar una operación nunca rompe el estado.
export function foldFindings(ops: readonly FindingOp[]): Finding[] {
  const state = new Map<string, Finding>();
  for (const op of ops) {
    if (op.op === 'record') state.set(keyString(keyOf(op.finding)), op.finding);
    else state.delete(keyString(op.key));
  }
  return [...state.values()].sort(compareFindings);
}

// Orden del odontograma: por pieza FDI y luego por llave.
export function compareFindings(a: Finding, b: Finding): number {
  return a.tooth - b.tooth || keyString(keyOf(a)).localeCompare(keyString(keyOf(b)));
}

// Operación que deshace `op`, dado el estado anterior a ella. Deshacer también
// es un evento: nada se borra del historial.
export function inverseOf(op: FindingOp, before: readonly Finding[]): FindingOp {
  const key = op.op === 'record' ? keyOf(op.finding) : op.key;
  const previous = before.find((finding) => keyString(keyOf(finding)) === keyString(key));
  return previous ? { op: 'record', finding: previous } : { op: 'remove', key };
}

// Lote que manda la web al registrar hallazgos. batchId lo genera el
// navegador: si la petición se repite (red inestable), no se duplica nada.
export const MAX_OPS_PER_BATCH = 64;
// De dónde salió el lote: a mano en el odontograma o confirmado desde un
// dictado. El autor es siempre quien confirmó (la IA propone, no registra).
export const FINDING_SOURCES = ['manual', 'dictation', 'radiograph'] as const;
export const findingSourceSchema = z.enum(FINDING_SOURCES);
export type FindingSource = z.infer<typeof findingSourceSchema>;
export const recordFindingsSchema = z.object({
  visitId: z.uuid(),
  batchId: z.uuid(),
  ops: z.array(findingOpSchema).min(1).max(MAX_OPS_PER_BATCH),
  source: findingSourceSchema.default('manual'),
});
export type RecordFindingsInput = z.input<typeof recordFindingsSchema>;
export type RecordFindings = z.infer<typeof recordFindingsSchema>;

export const chartEventSchema = z.object({
  id: z.number().int().positive(),
  visitId: z.uuid(),
  authorName: z.string(),
  at: z.iso.datetime({ offset: true }),
  op: findingOpSchema,
  source: findingSourceSchema,
});
export type ChartEvent = z.infer<typeof chartEventSchema>;

export const visitSchema = z.object({
  id: z.uuid(),
  visitedOn: z.iso.date(),
  dentistName: z.string(),
});
export type Visit = z.infer<typeof visitSchema>;

export const chartSchema = z.object({
  findings: z.array(findingSchema),
  events: z.array(chartEventSchema),
  visits: z.array(visitSchema),
});
export type Chart = z.infer<typeof chartSchema>;

export function pendingFindings(findings: readonly Finding[]): Finding[] {
  return findings.filter((finding) => isPending(finding.status) && finding.condition !== 'missing');
}
