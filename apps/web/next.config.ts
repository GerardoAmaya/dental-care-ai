import { existsSync } from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

// Next solo lee los .env de apps/web. Las variables compartidas viven en el
// .env de la raíz: se carga aquí sin pisar las que ya existen (nunca se
// imprime). En Cloud Run llegan del entorno y no hay archivo.
const rootEnv = path.resolve(import.meta.dirname, '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// Cabeceras de seguridad básicas. La CSP llega con el bloque de seguridad de
// la fase 0 (SECURITY.md, A02 y A08).
const SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(self)' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

// Dirección de la API vista desde el servidor de Next.
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000';

const nextConfig: NextConfig = {
  // Valores por defecto de la plantilla oficial de Next 16.4.
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  // @dental/ui se publica como código TypeScript y CSS sin compilar.
  transpilePackages: ['@dental/ui'],
  // El navegador habla con la API a través de la web (/api/v1/...): las
  // cookies de sesión son del mismo sitio y SameSite=Strict funciona aunque
  // la web y la API vivan en dominios distintos de Cloud Run (docs/adr/0005).
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${API_URL}/v1/:path*` }];
  },
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
};

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

export default withNextIntl(nextConfig);
