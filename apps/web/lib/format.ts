// Dinero con la convención de El Salvador: dólares con símbolo antes y coma de
// miles ("$1,540"). El "es" genérico de Intl usa la de España ("1540 US$").
const MONEY_LOCALE: Record<string, string> = { es: 'es-SV', en: 'en-US' };

export function formatMoney(usd: number, locale: string): string {
  return new Intl.NumberFormat(MONEY_LOCALE[locale] ?? 'en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(usd);
}
