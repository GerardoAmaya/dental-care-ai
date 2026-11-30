import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

// Proxy de Next 16 (antes middleware): redirige "/" al idioma que toca y
// agrega el prefijo de idioma a cada ruta.
export default createMiddleware(routing);

export const config = {
  // Todo menos rutas internas, la API de Next y archivos con extensión.
  matcher: '/((?!api|_next|_vercel|.*\\..*).*)',
};
