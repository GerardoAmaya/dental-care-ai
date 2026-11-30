import { type NextRequest, NextResponse } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

// Proxy de Next 16 (antes middleware).
const intl = createMiddleware(routing);

// IP del visitante: el último valor de X-Forwarded-For, que agrega el
// balanceador de Cloud Run. Los anteriores los puede escribir cualquiera.
function visitorIp(request: NextRequest): string | null {
  const hops = request.headers
    .get('x-forwarded-for')
    ?.split(',')
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops?.at(-1) ?? null;
}

// El navegador habla con la API a través de la web (/api/v1/...): las cookies
// de sesión son del mismo sitio y SameSite=Strict funciona aunque la web y la
// API vivan en dominios distintos de Cloud Run (docs/adr/0005). Se reescribe
// aquí y no con rewrites de next.config, porque esos se fijan al compilar y la
// misma imagen se despliega con API_URL distintas.
//
// Además se manda la IP real del visitante para el límite de peticiones de la
// API, firmada con la llave compartida (apps/api/src/common/client-ip.ts). Las
// cabeceras que mande el cliente con esos nombres se descartan siempre.
function forwardToApi(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const apiUrl = process.env.API_URL ?? 'http://127.0.0.1:4000';
  const headers = new Headers(request.headers);
  headers.delete('x-client-ip');
  headers.delete('x-proxy-key');
  const secret = process.env.PROXY_SHARED_SECRET;
  const ip = visitorIp(request);
  if (secret && ip) {
    headers.set('x-client-ip', ip);
    headers.set('x-proxy-key', secret);
  }
  return NextResponse.rewrite(new URL(`${pathname.slice('/api'.length)}${search}`, apiUrl), { request: { headers } });
}

export function proxy(request: NextRequest): NextResponse {
  if (request.nextUrl.pathname.startsWith('/api/v1/')) return forwardToApi(request);
  // El resto: redirige "/" al idioma que toca y agrega el prefijo de idioma.
  return intl(request);
}

export const config = {
  // La API, más todo lo que no sea interno ni archivo con extensión.
  matcher: ['/api/v1/:path*', '/((?!api|_next|_vercel|.*\\..*).*)'],
};
