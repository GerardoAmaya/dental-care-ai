// Fechas civiles de la clínica. Una consulta es "de hoy" según el reloj de la
// clínica, no el del servidor: en El Salvador (UTC-6), después de las 6 p. m.
// en UTC ya es mañana. Una sola zona mientras haya clínicas de un solo país.
export const CLINIC_TIME_ZONE = 'America/El_Salvador';

// AAAA-MM-DD del instante dado en la zona de la clínica.
export function civilDate(instant: Date = new Date(), timeZone: string = CLINIC_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
