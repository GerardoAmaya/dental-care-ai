import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';

// IP del visitante para el límite de peticiones (OWASP API4).
//
// El navegador llega a la API a través del proxy de la web. Desde la API, todas
// esas peticiones vienen de la IP de salida de la web: contar por req.ip juntaría
// a todos los usuarios en un solo cupo, y uno podría bloquear el login de otro.
// El proxy de la web (apps/web/proxy.ts) manda la IP real en x-client-ip junto
// con una llave compartida en x-proxy-key. La API solo cree esa cabecera si la
// llave coincide; si no (llamadas directas a la API o sin llave configurada),
// usa req.ip, que con TRUST_PROXY=1 es la IP que agregó el balanceador de Cloud
// Run y que el cliente no puede falsificar.

export const CLIENT_IP_HEADER = 'x-client-ip';
export const PROXY_KEY_HEADER = 'x-proxy-key';

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function clientIp(request: Pick<Request, 'headers' | 'ip'>, proxySecret: string | null): string {
  if (proxySecret) {
    const key = request.headers[PROXY_KEY_HEADER];
    const forwarded = request.headers[CLIENT_IP_HEADER];
    if (typeof key === 'string' && sameSecret(key, proxySecret) && typeof forwarded === 'string' && isIP(forwarded)) {
      return forwarded;
    }
  }
  return request.ip ?? 'unknown';
}
