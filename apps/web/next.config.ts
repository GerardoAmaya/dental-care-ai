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

const nextConfig: NextConfig = {
  // Valores por defecto de la plantilla oficial de Next 16.4.
  cacheComponents: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  // @dental/ui se publica como código TypeScript y CSS sin compilar.
  transpilePackages: ['@dental/ui'],
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
};

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

export default withNextIntl(nextConfig);
