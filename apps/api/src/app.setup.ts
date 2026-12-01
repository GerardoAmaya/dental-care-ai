import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { MAX_AUDIO_BYTES, type ApiError } from '@dental/shared';
import { json, raw } from 'express';
import helmet, { type HelmetOptions } from 'helmet';
import type { AppConfig } from './config/config.module.js';
import { AUDIO_TYPES } from './dictation/speech.service.js';

// Cabeceras de una API que solo responde JSON: ningún recurso se carga desde
// sus respuestas (CSP 'none'), nadie la enmarca, HSTS de dos años y sin
// Referer (OWASP API8).
export const HELMET_OPTIONS: HelmetOptions = {
  contentSecurityPolicy: {
    useDefaults: false,
    directives: { defaultSrc: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"], frameAncestors: ["'none'"] },
  },
  frameguard: { action: 'deny' },
  strictTransportSecurity: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
  referrerPolicy: { policy: 'no-referrer' },
};

// Tope de un cuerpo JSON; lo que pase responde 413 (OWASP API4). El audio del
// dictado tiene su propio límite (MAX_AUDIO_BYTES) y solo se acepta como
// audio/webm o audio/ogg.
export const JSON_BODY_LIMIT = '100kb';
export const RADIOGRAPH_BODY_LIMIT = '4.2mb';

// Configuración HTTP compartida por main.ts y las pruebas, para que las
// pruebas corran contra la misma app que producción. Llamar antes de init().
export function configureApp(app: INestApplication, config: Pick<AppConfig, 'webOrigins' | 'trustProxy'>): void {
  const express = app as NestExpressApplication;
  if (config.trustProxy) express.set('trust proxy', config.trustProxy);
  express.disable('x-powered-by');
  // El webhook de Stripe se verifica sobre el cuerpo crudo: va antes del
  // parser JSON, que deja pasar lo que ya se leyó.
  express.use('/v1/webhooks/stripe', raw({ type: 'application/json', limit: '256kb' }));
  // La radiografía va en JSON como data URL (hasta 3 MB de imagen): solo esa
  // ruta acepta un cuerpo grande.
  express.use(/^\/v1\/patients\/[^/]+\/radiograph\/analyze$/, json({ limit: RADIOGRAPH_BODY_LIMIT }));
  express.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  // El audio se lee solo en la ruta que lo transcribe: en cualquier otra, un
  // Content-Type de audio no hace que la API guarde 1 MB antes de autenticar.
  express.use('/v1/dictation/transcribe', raw({ type: Object.keys(AUDIO_TYPES), limit: MAX_AUDIO_BYTES }));
  app.use(helmet(HELMET_OPTIONS));
  // Solo la web puede llamar a la API desde el navegador. credentials: true
  // porque el refresh token viaja en cookie HttpOnly (ADR 0005).
  app.enableCors({
    origin: config.webOrigins,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'],
    credentials: true,
    maxAge: 600,
  });
  // Rutas versionadas (/v1/...), salvo el estado (OWASP API9).
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  app.enableShutdownHooks();
}

// Inicia la app y agrega el 404 final en JSON: fuera de las rutas de Nest,
// Express respondería HTML.
export async function initApp(app: INestApplication): Promise<void> {
  await app.init();
  app.use(
    (
      _request: unknown,
      response: { setHeader(name: string, value: string): void; status(code: number): { json(body: ApiError): void } },
    ) => {
      response.setHeader('Cache-Control', 'no-store');
      response.status(404).json({ code: 'not_found' });
    },
  );
}
