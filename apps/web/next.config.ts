import { existsSync } from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

// Next solo lee los .env de apps/web. Las variables compartidas viven en el
// .env de la raíz: se carga aquí sin pisar las que ya existen (nunca se
// imprime). En Cloud Run llegan del entorno y no hay archivo.
const rootEnv = path.resolve(import.meta.dirname, '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// CSP de mismo origen (SECURITY.md, A02 y A08). script-src necesita
// 'unsafe-inline': Next inyecta scripts en línea (payload RSC y el script del
// tema), y con Cache Components no hay nonces (la guía de Next 16 lo dice: un
// nonce obliga a renderizar cada petición). No hay ningún sink de HTML
// (dangerouslySetInnerHTML solo para el script fijo del tema). En desarrollo
// React necesita 'unsafe-eval'.
const isDev = process.env.NODE_ENV === 'development';
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS = [
  { key: 'Content-Security-Policy', value: CSP },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(self)' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

const nextConfig: NextConfig = {
  // Solo la imagen de Docker (apps/web/Dockerfile) construye con
  // BUILD_STANDALONE=1: .next/standalone con un server.js mínimo.
  ...(process.env.BUILD_STANDALONE === '1' ? { output: 'standalone' as const } : {}),
  // Valores por defecto de la plantilla oficial de Next 16.4.
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  // @dental/ui y @dental/odontogram se publican como TypeScript y CSS sin compilar.
  transpilePackages: ['@dental/ui', '@dental/odontogram'],
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
};

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

export default withNextIntl(nextConfig);
