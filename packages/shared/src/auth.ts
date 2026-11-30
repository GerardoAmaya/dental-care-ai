import { z } from 'zod';
import { localeSchema } from './locales.js';

// Roles por clínica. El dueño administra, el dentista diagnostica y cobra, el
// asistente registra pero no firma ni cobra.
export const ROLES = ['owner', 'dentist', 'assistant'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

// El correo se compara siempre en minúsculas (la base lo exige con un CHECK).
export const loginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(1).max(256),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const sessionUserSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: roleSchema,
  locale: localeSchema,
  clinic: z.object({ id: z.uuid(), name: z.string() }),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;
