import { LOCAL_DATABASE_URL, parseEnv } from './env.js';

const SECRET = 'x'.repeat(32);

describe('parseEnv', () => {
  it('usa valores locales por defecto fuera de producción', () => {
    expect(parseEnv({ JWT_SECRET: SECRET })).toEqual({
      nodeEnv: 'development',
      port: 4000,
      host: '127.0.0.1',
      trustProxy: 0,
      webOrigins: ['http://localhost:3000'],
      databaseUrl: LOCAL_DATABASE_URL,
      version: 'dev',
      auth: {
        jwtSecret: SECRET,
        cookieSecure: false,
        refreshCookiePath: '/api/v1/auth',
        demoEnabled: true,
        demoEmail: 'demo@dentalcare.test',
      },
    });
  });

  it('se conecta como dental_app, nunca como el dueño', () => {
    expect(LOCAL_DATABASE_URL).toMatch(/^postgresql:\/\/dental_app:/);
  });

  it('en Cloud Run usa el PORT asignado y escucha en todas las interfaces', () => {
    const config = parseEnv({ JWT_SECRET: SECRET, PORT: '8080' });
    expect(config.port).toBe(8080);
    expect(config.host).toBe('0.0.0.0');
  });

  it('exige DATABASE_URL en producción y cookies seguras por defecto', () => {
    expect(() => parseEnv({ JWT_SECRET: SECRET, NODE_ENV: 'production' })).toThrow(/DATABASE_URL/);
    expect(
      parseEnv({ JWT_SECRET: SECRET, NODE_ENV: 'production', DATABASE_URL: 'postgresql://a' }).auth.cookieSecure,
    ).toBe(true);
  });

  it('exige un JWT_SECRET de al menos 32 caracteres sin mostrar su valor', () => {
    expect(() => parseEnv({})).toThrow(/JWT_SECRET/);
    try {
      parseEnv({ JWT_SECRET: 'corto-y-secreto' });
    } catch (error) {
      expect(String(error)).toMatch(/JWT_SECRET/);
      expect(String(error)).not.toContain('corto-y-secreto');
    }
  });

  it('normaliza WEB_ORIGIN al origen, sin barra final', () => {
    expect(
      parseEnv({ JWT_SECRET: SECRET, WEB_ORIGIN: 'https://dental.example/, https://www.dental.example' }).webOrigins,
    ).toEqual(['https://dental.example', 'https://www.dental.example']);
  });

  it('rechaza un origen que no es URL y un puerto que no es número', () => {
    expect(() => parseEnv({ JWT_SECRET: SECRET, WEB_ORIGIN: 'no-es-url' })).toThrow(/WEB_ORIGIN/);
    expect(() => parseEnv({ JWT_SECRET: SECRET, API_PORT: 'abc' })).toThrow(/API_PORT/);
  });
});
