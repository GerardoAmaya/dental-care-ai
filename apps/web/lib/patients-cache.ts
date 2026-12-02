import type { PatientList, PatientSummary, SessionUser } from '@dental/shared';

// Pacientes ya vistos en la lista, en memoria del navegador (nunca en disco).
// La ficha los usa para pintar el nombre en el mismo instante de la
// navegación: así la transición puede mover el nombre de la lista al
// encabezado. La ficha siempre confirma con la API, que registra la lectura en
// la auditoría.
const cache = new Map<string, PatientSummary>();

// La última lista con su sesión, también solo en memoria. Al cambiar de idioma
// la app se vuelve a montar: con esto pinta al instante lo que ya tenía y lo
// confirma con la API en segundo plano, en vez de esperar con la pantalla vacía.
let home: { user: SessionUser; patients: PatientList } | null = null;

export function rememberHome(user: SessionUser, patients: PatientList): void {
  home = { user, patients };
  rememberPatients(patients.items);
}

export function cachedHome(): { user: SessionUser; patients: PatientList } | null {
  return home;
}

export function rememberPatients(patients: readonly PatientSummary[]): void {
  for (const patient of patients) cache.set(patient.id, patient);
}

export function cachedPatient(id: string): PatientSummary | undefined {
  return cache.get(id);
}

// Al salir de la sesión no queda nada en memoria.
export function forgetPatients(): void {
  cache.clear();
  home = null;
}

export function ageOn(birthDate: string, today = new Date()): number {
  const [year, month, day] = birthDate.split('-').map(Number) as [number, number, number];
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
  return age;
}
