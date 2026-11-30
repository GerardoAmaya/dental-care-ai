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
