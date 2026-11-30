import { z } from 'zod';

// Todos los errores de la API salen como { code } y la web traduce el código:
// ningún mensaje en un idioma fijo ni detalle interno llega al navegador.
export const API_ERROR_CODES = [
  'invalid_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'gone',
  'payload_too_large',
  'rate_limited',
  'internal_error',
  'service_unavailable',
] as const;

export const apiErrorSchema = z.object({
  code: z.enum(API_ERROR_CODES),
  issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

// /health responde 200 aunque esté degradado: el estado va en el cuerpo. Un
// 503 haría que el orquestador reinicie el contenedor en bucle por un problema
// de la base que reiniciar no arregla (decisión heredada de smart-report-ia).
export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  checks: z.object({
    database: z.enum(['up', 'down']),
  }),
  version: z.string(),
  uptimeSeconds: z.number().int().nonnegative(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
