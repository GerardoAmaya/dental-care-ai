import { z } from 'zod';
import { surfaceSchema, toothNumberSchema } from './fdi.js';

// Estado de un hallazgo. Convención visual del odontograma: rojo para lo
// pendiente (diagnóstico y plan) y azul para lo hecho (realizado y existente).
export const FINDING_STATUSES = ['diagnosis', 'planned', 'done', 'existing'] as const;
export const findingStatusSchema = z.enum(FINDING_STATUSES);
export type FindingStatus = z.infer<typeof findingStatusSchema>;

export function isPending(status: FindingStatus): boolean {
  return status === 'diagnosis' || status === 'planned';
}

// Condiciones por superficie y por pieza completa.
export const SURFACE_CONDITIONS = ['caries', 'resin', 'sealant'] as const;
export const TOOTH_CONDITIONS = ['root_canal', 'crown', 'extraction', 'missing', 'implant'] as const;

export const surfaceConditionSchema = z.enum(SURFACE_CONDITIONS);
export const toothConditionSchema = z.enum(TOOTH_CONDITIONS);
export type SurfaceCondition = z.infer<typeof surfaceConditionSchema>;
export type ToothCondition = z.infer<typeof toothConditionSchema>;

// Un hallazgo es de superficie (lleva superficie) o de pieza (no la lleva).
// Mezclarlos es un error de dominio, no un dato opcional.
export const findingSchema = z.discriminatedUnion('scope', [
  z.object({
    scope: z.literal('surface'),
    tooth: toothNumberSchema,
    surface: surfaceSchema,
    condition: surfaceConditionSchema,
    status: findingStatusSchema,
  }),
  z.object({
    scope: z.literal('tooth'),
    tooth: toothNumberSchema,
    condition: toothConditionSchema,
    status: findingStatusSchema,
  }),
]);

export type Finding = z.infer<typeof findingSchema>;
