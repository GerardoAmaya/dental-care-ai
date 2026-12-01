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
      rateLimitScale: 1,
      rateLimitStore: 'memory',
      ai: { provider: 'none', apiKey: null, model: 'claude-opus-5-5', speech: 'none' },
      consent: { certP12: null, certPassword: '' },
      payments: { provider: 'none', stripeSecretKey: null, stripeWebhookSecret: null },
      auth: {
        jwtSecret: SECRET,
        cookieSecure: false,
        refreshCookiePath: '/api/v1/auth',
        patientCookiePath: '/api/v1/public',
        demoEnabled: true,
        proxySharedSecret: null,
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
      parseEnv({ JWT_SECRET: SECRET, NODE_ENV: 'production', DATABASE_URL: 'postgresql://a', CLINIC_CERT_P12: 'x' })
        .auth.cookieSecure,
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

  it('no acepta escalar los límites en producción', () => {
    const prod = {
      JWT_SECRET: SECRET,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://a',
      CLINIC_CERT_P12: 'x',
    } as const;
    expect(() => parseEnv({ ...prod, RATE_LIMIT_SCALE: '20' })).toThrow(/RATE_LIMIT_SCALE/);
    expect(parseEnv({ JWT_SECRET: SECRET, NODE_ENV: 'test', RATE_LIMIT_SCALE: '20' }).rateLimitScale).toBe(20);
  });

  it('IA: Claude solo con llave, y el intérprete de pruebas nunca en producción', () => {
    const base = { JWT_SECRET: SECRET, NODE_ENV: 'test' as const };
    expect(parseEnv({ ...base, ANTHROPIC_API_KEY: 'sk-ant-test' }).ai.provider).toBe('anthropic');
    expect(parseEnv({ ...base, AI_PROVIDER: 'fake' }).ai.provider).toBe('fake');
    expect(() => parseEnv({ ...base, AI_PROVIDER: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
    const prod = {
      JWT_SECRET: SECRET,
      NODE_ENV: 'production' as const,
      DATABASE_URL: 'postgresql://x@y/z',
      CLINIC_CERT_P12: 'x',
    };
    expect(() => parseEnv({ ...prod, AI_PROVIDER: 'fake' })).toThrow(/AI_PROVIDER/);
    // El error nombra la variable, nunca su valor.
    expect(() => parseEnv({ ...base, AI_PROVIDER: 'anthropic' })).not.toThrow(/sk-ant/);
  });

  it('pagos: solo llaves de prueba de Stripe, y el cobro falso nunca en producción', () => {
    const base = { JWT_SECRET: SECRET, NODE_ENV: 'test' as const };
    expect(() => parseEnv({ ...base, STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' })).toThrow(
      /STRIPE_SECRET_KEY/,
    );
    expect(() => parseEnv({ ...base, STRIPE_SECRET_KEY: 'sk_test_x' })).toThrow(/STRIPE_WEBHOOK_SECRET/);
    expect(
      parseEnv({ ...base, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' }).payments.provider,
    ).toBe('stripe');
    const prod = { ...base, NODE_ENV: 'production' as const, DATABASE_URL: 'postgresql://x@y/z', CLINIC_CERT_P12: 'x' };
    expect(() => parseEnv({ ...prod, PAYMENT_PROVIDER: 'fake' })).toThrow(/PAYMENT_PROVIDER/);
    expect(() => parseEnv({ ...prod, CLINIC_CERT_P12: undefined })).toThrow(/CLINIC_CERT_P12/);
  });

  it('la demo falla cerrado: apagada en producción salvo que se pida', () => {
    const prod = {
      JWT_SECRET: SECRET,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://a',
      CLINIC_CERT_P12: 'x',
    } as const;
    expect(parseEnv(prod).auth.demoEnabled).toBe(false);
    expect(parseEnv({ ...prod, DEMO_ENABLED: 'true' }).auth.demoEnabled).toBe(true);
    expect(parseEnv({ JWT_SECRET: SECRET }).auth.demoEnabled).toBe(true);
  });

  it('exige una llave de proxy de al menos 32 caracteres si se da', () => {
    expect(() => parseEnv({ JWT_SECRET: SECRET, PROXY_SHARED_SECRET: 'corta' })).toThrow(/PROXY_SHARED_SECRET/);
    expect(parseEnv({ JWT_SECRET: SECRET, PROXY_SHARED_SECRET: 'p'.repeat(32) }).auth.proxySharedSecret).toBe(
      'p'.repeat(32),
    );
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
