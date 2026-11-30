import type { PatientSummary } from '@dental/shared';

// Pacientes ya vistos en la lista, en memoria del navegador (nunca en disco).
// La ficha los usa para pintar el nombre en el mismo instante de la
// navegación: así la transición puede mover el nombre de la lista al
// encabezado. La ficha siempre confirma con la API, que registra la lectura en
// la auditoría.
const cache = new Map<string, PatientSummary>();

export function rememberPatients(patients: readonly PatientSummary[]): void {
  for (const patient of patients) cache.set(patient.id, patient);
}

export function cachedPatient(id: string): PatientSummary | undefined {
  return cache.get(id);
}

// Al salir de la sesión no queda nada en memoria.
export function forgetPatients(): void {
  cache.clear();
}

export function ageOn(birthDate: string, today = new Date()): number {
  const [year, month, day] = birthDate.split('-').map(Number) as [number, number, number];
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
  return age;
}
