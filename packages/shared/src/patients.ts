import { z } from 'zod';

// Paciente mínimo de la fase 0. La fecha de nacimiento viaja como AAAA-MM-DD,
// sin hora ni zona, porque es una fecha civil y no un instante.
export const patientSummarySchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  birthDate: z.iso.date(),
});
export type PatientSummary = z.infer<typeof patientSummarySchema>;

// En la lista, cada paciente trae además lo que la dentista necesita ver de un
// vistazo: cuándo vino, cuánto tiene pendiente y en qué va su plan.
export const PLAN_STATES = ['none', 'to_sign', 'to_pay'] as const;
export const patientListItemSchema = patientSummarySchema.extend({
  lastVisitOn: z.iso.date().nullable(),
  // Tratamientos pendientes (diagnóstico o plan) en el odontograma.
  pendingCount: z.number().int().nonnegative(),
  // Una etapa espera firma (to_sign) o pago (to_pay); none si nada espera.
  planState: z.enum(PLAN_STATES),
});
export type PatientListItem = z.infer<typeof patientListItemSchema>;

export const patientListSchema = z.object({ items: z.array(patientListItemSchema) });
export type PatientList = z.infer<typeof patientListSchema>;

// Alta de paciente. La fecha de nacimiento no puede ser futura ni de hace más
// de 120 años.
export const createPatientSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  birthDate: z.iso.date().refine(
    (value) => {
      const date = new Date(`${value}T00:00:00Z`);
      const now = new Date();
      return date <= now && now.getUTCFullYear() - date.getUTCFullYear() <= 120;
    },
    { message: 'invalid_birth_date' },
  ),
});
export type CreatePatient = z.infer<typeof createPatientSchema>;
