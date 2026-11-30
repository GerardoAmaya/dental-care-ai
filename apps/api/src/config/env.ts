import { z } from 'zod';

// Postgres local de docker-compose.yml. Solo vale fuera de producción: en
// producción DATABASE_URL es obligatoria.
export const LOCAL_DATABASE_URL = 'postgresql://dental:dental@127.0.0.1:5435/dental';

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
    // Orígenes de la web permitidos por CORS, separados por coma. Se
    // normalizan al origen, que es lo que compara el navegador.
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
    // Versión desplegada (commit), para /health. La pone el CI.
    APP_VERSION: z.string().min(1).default('dev'),
  })
  .transform((env, context) => {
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
