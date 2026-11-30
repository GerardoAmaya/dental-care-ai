// Lectura de cookies sin dependencias: solo se necesitan dos nombres.
export const ACCESS_COOKIE = 'dc_access';
export const REFRESH_COOKIE = 'dc_refresh';
// Sesión corta del paciente con su link (solo viaja a /api/v1/public).
export const PATIENT_COOKIE = 'dc_patient';

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      const value = part.slice(index + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}
