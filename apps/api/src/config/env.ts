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
    // Versión desplegada (commit), para /health. La pone el CI.
    APP_VERSION: z.string().min(1).default('dev'),
  })
  .transform((env, context) => {
    if (env.RATE_LIMIT_SCALE !== 1 && env.NODE_ENV === 'production') {
      context.addIssue({ code: 'custom', path: ['RATE_LIMIT_SCALE'], message: 'no se permite en producción' });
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
    return {
      nodeEnv: env.NODE_ENV,
      port: env.API_PORT ?? env.PORT ?? 4000,
      host: env.API_HOST ?? (env.PORT ? '0.0.0.0' : '127.0.0.1'),
      trustProxy: env.TRUST_PROXY,
      webOrigins: env.WEB_ORIGIN,
      databaseUrl: env.DATABASE_URL ?? LOCAL_DATABASE_URL,
      version: env.APP_VERSION,
      rateLimitScale: env.RATE_LIMIT_SCALE,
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
