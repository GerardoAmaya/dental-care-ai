// Observabilidad de la API. Se carga ANTES que la app con `node --import`
// (Dockerfile y script start): las instrumentaciones de http, express y pg
// tienen que parchear esos módulos antes de que se usen.
//
// Todo está apagado sin configuración:
// - Sentry (errores) solo con SENTRY_DSN.
// - Trazas solo con TRACING_EXPORTER: "gcp" (Cloud Trace, en Cloud Run) o
//   "console" (para verlas en local).
//
// Nunca salen datos clínicos ni credenciales: Sentry no manda PII y se borran
// cuerpo, cookies, cabeceras de autorización y query de cada evento; las
// trazas de pg no llevan los valores de las consultas. beforeSend borra lo mismo
// otra vez por si una versión futura cambia los valores por defecto.
import * as Sentry from '@sentry/nestjs';
import { TraceExporter } from '@google-cloud/opentelemetry-cloud-trace-exporter';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ConsoleSpanExporter, type SpanExporter } from '@opentelemetry/sdk-trace-base';
import { loadWorkspaceEnv } from './config/load-env.js';

loadWorkspaceEnv();

const version = process.env.APP_VERSION ?? 'dev';
const environment = process.env.NODE_ENV ?? 'development';

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment,
    release: version,
    // Nada de datos del usuario ni de la petición (Sentry 11: dataCollection).
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
    },
    // Las trazas las maneja OpenTelemetry (abajo): Sentry no registra un
    // proveedor que compita con el nuestro y solo recibe errores.
    enableOpenTelemetrySetup: false,
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) {
        delete event.request.data;
        delete event.request.cookies;
        delete event.request.query_string;
        if (event.request.headers) {
          for (const name of ['cookie', 'authorization', 'x-proxy-key', 'x-client-ip'])
            delete event.request.headers[name];
        }
      }
      delete event.user;
      return event;
    },
  });
}

function exporter(): SpanExporter | null {
  if (process.env.TRACING_EXPORTER === 'gcp') return new TraceExporter();
  if (process.env.TRACING_EXPORTER === 'console') return new ConsoleSpanExporter();
  return null;
}

const traceExporter = exporter();
if (traceExporter) {
  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      'service.name': 'dental-api',
      'service.version': version,
      'deployment.environment.name': environment,
    }),
    traceExporter,
    instrumentations: [
      // /health lo consultan sondas y el monitor: no vale una traza cada vez.
      new HttpInstrumentation({ ignoreIncomingRequestHook: (request) => request.url === '/health' }),
      new ExpressInstrumentation(),
      new PgInstrumentation({ enhancedDatabaseReporting: false }),
    ],
  });
  sdk.start();
  process.once('SIGTERM', () => void sdk.shutdown());
}
