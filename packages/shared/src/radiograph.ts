import { z } from 'zod';
import { proposalSchema } from './dictation.js';

// Radiografía con IA (fase 7, docs/adr/0018). Siempre sugerencia: las
// propuestas pasan por la misma revisión que el dictado.

export const MAX_RADIOGRAPH_BYTES = 3_000_000;

export const hiddenCariesSchema = z.object({
  tooth: z.number().int(),
  surface: z.enum(['occlusal', 'mesial', 'distal']),
});
export type HiddenCariesItem = z.infer<typeof hiddenCariesSchema>;

// Radiografía de ejemplo: panorámica sintética del odontograma del paciente
// con caries ocultas al azar. La respuesta viene con ella para calificar a la
// IA después de analizarla (es una demostración, no un examen).
export const radiographSampleSchema = z.object({
  image: z.string().startsWith('data:image/png;base64,'),
  hidden: z.array(hiddenCariesSchema),
});
export type RadiographSample = z.infer<typeof radiographSampleSchema>;

export const analyzeRadiographSchema = z.object({
  image: z
    .string()
    .max(Math.ceil((MAX_RADIOGRAPH_BYTES * 4) / 3) + 64)
    .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/),
  // Solo con una radiografía de ejemplo: para calificar lo encontrado.
  hidden: z.array(hiddenCariesSchema).max(10).optional(),
});
export type AnalyzeRadiograph = z.infer<typeof analyzeRadiographSchema>;

export const radiographScoreSchema = z.object({
  hidden: z.number().int().nonnegative(),
  found: z.number().int().nonnegative(),
  surfaceCorrect: z.number().int().nonnegative(),
  falseAlarms: z.number().int().nonnegative(),
});
export type RadiographScore = z.infer<typeof radiographScoreSchema>;

export const radiographResultSchema = z.object({
  proposals: z.array(proposalSchema),
  unrecognized: z.array(z.string()),
  score: radiographScoreSchema.nullable(),
});
export type RadiographResult = z.infer<typeof radiographResultSchema>;
