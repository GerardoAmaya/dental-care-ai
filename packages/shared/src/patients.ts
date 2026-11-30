import { z } from 'zod';

// Paciente mínimo de la fase 0. La fecha de nacimiento viaja como AAAA-MM-DD,
// sin hora ni zona, porque es una fecha civil y no un instante.
export const patientSummarySchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  birthDate: z.iso.date(),
});
export type PatientSummary = z.infer<typeof patientSummarySchema>;

export const patientListSchema = z.object({ items: z.array(patientSummarySchema) });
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
