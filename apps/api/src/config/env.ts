import { z } from 'zod';

// Valores locales (docker-compose.yml). Solo valen fuera de producción.
// La API se conecta como dental_app, nunca como el dueño (docs/adr/0003).
export const LOCAL_DATABASE_URL = 'postgresql://dental_app:dental_app_dev_only@127.0.0.1:5435/dental';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    // Puerto propio; si falta, el que asigna Cloud Run (PORT) o 4000.
    API_PORT: z.coerce.number().int().positive().optional(),
    PORT: z.coerce.number().int().positive().optional(),
    // 127.0.0.1 en desarrollo; 0.0.0.0 dentro de un contenedor.
    API_HOST: z.string().min(1).optional(),
    // Saltos de proxy de confianza para leer la IP real (Cloud Run: 1).
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    // Orígenes de la web, separados por coma: CORS y la revisión de Origin en
    // las peticiones que cambian datos. Se normalizan al origen.
    WEB_ORIGIN: z
      .string()
      .default('http://localhost:3000')
      .transform((value, context) => {
        const origins = value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
        if (origins.some((item) => !z.url().safeParse(item).success)) {
          context.addIssue({ code: 'custom', message: 'Invalid URL' });
          return z.NEVER;
        }
        return origins.map((item) => new URL(item).origin);
      }),
    DATABASE_URL: z.string().min(1).optional(),
    // Firma de los access tokens (HS256). Mínimo 32 caracteres; nunca se imprime.
    JWT_SECRET: z.string().min(32, 'mínimo 32 caracteres'),
    // Cookies solo por HTTPS. Por defecto, sí en producción.
    COOKIE_SECURE: z.enum(['true', 'false']).optional(),
    // Ruta de la cookie del refresh token: solo viaja al refrescar o salir.
    // Vista desde el navegador, la API está detrás de /api en la web.
    REFRESH_COOKIE_PATH: z.string().startsWith('/').default('/api/v1/auth'),
    // Ruta de la cookie del paciente con su link: solo viaja a las rutas públicas.
    PATIENT_COOKIE_PATH: z.string().startsWith('/').default('/api/v1/public'),
    // Demo de un clic (datos ficticios, prisma/seed.ts). Falla cerrado: en
    // producción solo se activa si se pide explícitamente (Terraform lo hace).
    DEMO_ENABLED: z.enum(['true', 'false']).optional(),
    DEMO_USER_EMAIL: z.email().default('demo@dentalcare.test'),
    // Llave compartida con el servidor de la web. Solo con ella la API cree la
    // cabecera x-client-ip que pone el proxy de la web (common/client-ip.ts).
    PROXY_SHARED_SECRET: z.string().min(32, 'mínimo 32 caracteres').optional(),
    // Multiplica los límites de peticiones. Solo para las pruebas de navegador,
    // que entran con la demo decenas de veces por minuto desde una IP. En
    // producción no se define (1) y no se acepta en NODE_ENV=production.
    RATE_LIMIT_SCALE: z.coerce.number().int().min(1).max(100).default(1),
    // Dónde se cuentan los golpes del límite de peticiones: database (todas las
    // instancias comparten el contador) o memory (por instancia). Por defecto,
    // database en producción y memory fuera de ella.
    RATE_LIMIT_STORE: z.enum(['memory', 'database']).optional(),
    // Versión desplegada (commit), para /health. La pone el CI.
    APP_VERSION: z.string().min(1).default('dev'),
    // Dictado con IA (fase 3, docs/adr/0015). Nunca se imprime la llave.
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    // anthropic: Claude. fake: intérprete por reglas, solo para pruebas (no se
    // acepta en producción). none: sin IA. Por defecto, anthropic si hay llave.
    AI_PROVIDER: z.enum(['anthropic', 'fake', 'none']).optional(),
    AI_MODEL: z.string().min(1).default('claude-opus-5-5'),
    // Voz a texto en el servidor: google (Speech-to-Text con la cuenta de
    // servicio de Cloud Run) o none (el doctor escribe o pega el dictado).
    SPEECH_PROVIDER: z.enum(['google', 'none']).default('none'),
    // Certificado de la clínica (PKCS#12 en base64) para sellar los
    // consentimientos (docs/adr/0008). Sin él, fuera de producción se genera
    // uno autofirmado en memoria al arrancar.
    CLINIC_CERT_P12: z.string().min(1).optional(),
    CLINIC_CERT_PASSWORD: z.string().default(''),
    // Pago (docs/adr/0010): stripe solo con llaves de prueba; fake cobra al
    // instante y es solo para pruebas (prohibido en producción); none apaga el
    // cobro en línea. Por defecto, stripe si hay llave.
    PAYMENT_PROVIDER: z.enum(['stripe', 'fake', 'none']).optional(),
    STRIPE_SECRET_KEY: z.string().startsWith('sk_test_', 'solo llaves de prueba').optional(),
    STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),
  })
  .transform((env, context) => {
    if (env.RATE_LIMIT_SCALE !== 1 && env.NODE_ENV === 'production') {
      context.addIssue({ code: 'custom', path: ['RATE_LIMIT_SCALE'], message: 'no se permite en producción' });
      return z.NEVER;
    }
    if (env.AI_PROVIDER === 'fake' && env.NODE_ENV === 'production') {
      context.addIssue({ code: 'custom', path: ['AI_PROVIDER'], message: 'no se permite en producción' });
      return z.NEVER;
    }
    if (env.PAYMENT_PROVIDER === 'fake' && env.NODE_ENV === 'production') {
      context.addIssue({ code: 'custom', path: ['PAYMENT_PROVIDER'], message: 'no se permite en producción' });
      return z.NEVER;
    }
    const payments = env.PAYMENT_PROVIDER ?? (env.STRIPE_SECRET_KEY ? 'stripe' : 'none');
    if (payments === 'stripe' && (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET)) {
      context.addIssue({ code: 'custom', path: ['STRIPE_WEBHOOK_SECRET'], message: 'Stripe necesita las dos llaves' });
      return z.NEVER;
    }
    if (env.AI_PROVIDER === 'anthropic' && !env.ANTHROPIC_API_KEY) {
      context.addIssue({
        code: 'custom',
        path: ['ANTHROPIC_API_KEY'],
        message: 'obligatoria con AI_PROVIDER=anthropic',
      });
      return z.NEVER;
    }
    if (!env.DATABASE_URL && env.NODE_ENV === 'production') {
      context.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL es obligatoria en producción',
      });
      return z.NEVER;
    }
    if (!env.CLINIC_CERT_P12 && env.NODE_ENV === 'production') {
      context.addIssue({ code: 'custom', path: ['CLINIC_CERT_P12'], message: 'obligatorio en producción' });
      return z.NEVER;
    }
    return {
      nodeEnv: env.NODE_ENV,
      port: env.API_PORT ?? env.PORT ?? 4000,
      host: env.API_HOST ?? (env.PORT ? '0.0.0.0' : '127.0.0.1'),
      trustProxy: env.TRUST_PROXY,
      webOrigins: env.WEB_ORIGIN,
      databaseUrl: env.DATABASE_URL ?? LOCAL_DATABASE_URL,
      version: env.APP_VERSION,
      rateLimitScale: env.RATE_LIMIT_SCALE,
      rateLimitStore: env.RATE_LIMIT_STORE ?? (env.NODE_ENV === 'production' ? 'database' : 'memory'),
      ai: {
        provider: env.AI_PROVIDER ?? (env.ANTHROPIC_API_KEY ? 'anthropic' : 'none'),
        apiKey: env.ANTHROPIC_API_KEY ?? null,
        model: env.AI_MODEL,
        speech: env.SPEECH_PROVIDER,
      },
      consent: {
        certP12: env.CLINIC_CERT_P12 ?? null,
        certPassword: env.CLINIC_CERT_PASSWORD,
      },
      payments: {
        provider: env.PAYMENT_PROVIDER ?? (env.STRIPE_SECRET_KEY ? 'stripe' : 'none'),
        stripeSecretKey: env.STRIPE_SECRET_KEY ?? null,
        stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET ?? null,
      },
      auth: {
        jwtSecret: env.JWT_SECRET,
        cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : env.NODE_ENV === 'production',
        refreshCookiePath: env.REFRESH_COOKIE_PATH,
        patientCookiePath: env.PATIENT_COOKIE_PATH,
        demoEnabled: env.DEMO_ENABLED ? env.DEMO_ENABLED === 'true' : env.NODE_ENV !== 'production',
        proxySharedSecret: env.PROXY_SHARED_SECRET ?? null,
        demoEmail: env.DEMO_USER_EMAIL.toLowerCase(),
      },
    };
  });

export type AppConfig = z.infer<typeof envSchema>;

// Valida las variables una vez al arrancar. El error dice qué variable falla,
// nunca su valor.
export function parseEnv(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Configuración inválida: ${fields}`);
  }
  return result.data;
}
