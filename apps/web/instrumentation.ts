import type { Instrumentation } from 'next';

// Errores del servidor de la web a Sentry, solo si hay SENTRY_DSN. El SDK se
// carga en el runtime de Node y nada más: sin DSN no se importa. Sin datos del
// usuario ni de la petición (Sentry 11: dataCollection), igual que la API.
let enabled = false;

export async function register(): Promise<void> {
  if (!process.env.SENTRY_DSN || process.env.NEXT_RUNTIME !== 'nodejs') return;
  const Sentry = await import('@sentry/nextjs');
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV,
    release: process.env.APP_VERSION,
    tracesSampleRate: 0,
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
  });
  enabled = true;
}

export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (!enabled) return;
  const Sentry = await import('@sentry/nextjs');
  Sentry.captureRequestError(...args);
};
