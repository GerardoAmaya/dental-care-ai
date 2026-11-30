import { type NextRequest, NextResponse } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

// Proxy de Next 16 (antes middleware).
const intl = createMiddleware(routing);

// El navegador habla con la API a través de la web (/api/v1/...): las cookies
// de sesión son del mismo sitio y SameSite=Strict funciona aunque la web y la
// API vivan en dominios distintos de Cloud Run (docs/adr/0005). Se reescribe
// aquí y no con rewrites de next.config, porque esos se fijan al compilar y la
// misma imagen se despliega con API_URL distintas.
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith('/api/v1/')) {
    const apiUrl = process.env.API_URL ?? 'http://127.0.0.1:4000';
    return NextResponse.rewrite(new URL(`${pathname.slice('/api'.length)}${search}`, apiUrl));
  }
  // El resto: redirige "/" al idioma que toca y agrega el prefijo de idioma.
  return intl(request);
}

export const config = {
  // La API, más todo lo que no sea interno ni archivo con extensión.
  matcher: ['/api/v1/:path*', '/((?!api|_next|_vercel|.*\\..*).*)'],
};
