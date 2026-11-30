import { z } from 'zod';
import { findingSchema } from './findings.js';
import { quoteSchema } from './treatments.js';

// Link del paciente (fase 2). El token es opaco, de 256 bits, y en la base solo
// se guarda su hash. El paciente lo abre sin cuenta y confirma su fecha de
// nacimiento antes de ver datos clínicos.

// Token en la URL: 43 caracteres base64url (32 bytes).
export const shareTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const shareLinkSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }),
  revokedAt: z.iso.datetime({ offset: true }).nullable(),
  lastOpenedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type ShareLink = z.infer<typeof shareLinkSchema>;

// Respuesta al crear un link: el token se muestra una sola vez.
export const createdShareLinkSchema = shareLinkSchema.extend({ token: shareTokenSchema });
export type CreatedShareLink = z.infer<typeof createdShareLinkSchema>;

export const shareLinkListSchema = z.object({ items: z.array(shareLinkSchema) });

export const verifyShareLinkSchema = z.object({
  token: shareTokenSchema,
  birthDate: z.iso.date(),
});
export type VerifyShareLink = z.infer<typeof verifyShareLinkSchema>;

// Lo que ve el paciente: su nombre de pila, la clínica, sus hallazgos y el
// presupuesto. Nada más del expediente.
export const patientViewSchema = z.object({
  clinicName: z.string(),
  firstName: z.string(),
  findings: z.array(findingSchema),
  quote: quoteSchema,
});
export type PatientView = z.infer<typeof patientViewSchema>;
