import { DEFAULT_LOCALE, LOCALES } from '@dental/shared';
import { defineRouting } from 'next-intl/routing';

// Rutas por idioma: /es (predeterminado) y /en. Los idiomas vienen del
// paquete compartido, los mismos que valida la API.
export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
});
