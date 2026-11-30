// Dinero con la convención de El Salvador: dólares con símbolo antes y coma de
// miles ("$1,540"). El "es" genérico de Intl usa la de España ("1540 US$").
const MONEY_LOCALE: Record<string, string> = { es: 'es-SV', en: 'en-US' };

function formatter(locale: string, fractionDigits: number): Intl.NumberFormat {
  return new Intl.NumberFormat(MONEY_LOCALE[locale] ?? 'en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

export function formatMoney(usd: number, locale: string): string {
  return formatter(locale, 0).format(usd);
}

// Centavos enteros (docs/adr/0013): sin decimales si son dólares exactos.
export function formatCents(cents: number, locale: string): string {
  return formatter(locale, cents % 100 === 0 ? 0 : 2).format(cents / 100);
}
