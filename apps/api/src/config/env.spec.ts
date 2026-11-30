import { LOCAL_DATABASE_URL, parseEnv } from './env.js';

describe('parseEnv', () => {
  it('usa valores locales por defecto fuera de producción', () => {
    expect(parseEnv({})).toEqual({
      nodeEnv: 'development',
      port: 4000,
      host: '127.0.0.1',
      trustProxy: 0,
      webOrigins: ['http://localhost:3000'],
      databaseUrl: LOCAL_DATABASE_URL,
      version: 'dev',
    });
  });

  it('en Cloud Run usa el PORT asignado y escucha en todas las interfaces', () => {
    const config = parseEnv({ PORT: '8080' });
    expect(config.port).toBe(8080);
    expect(config.host).toBe('0.0.0.0');
  });

  it('exige DATABASE_URL en producción sin mostrar valores', () => {
    expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL/);
  });

  it('normaliza WEB_ORIGIN al origen, sin barra final', () => {
    expect(parseEnv({ WEB_ORIGIN: 'https://dental.example/, https://www.dental.example' }).webOrigins).toEqual([
      'https://dental.example',
      'https://www.dental.example',
    ]);
  });

  it('rechaza un origen que no es URL y un puerto que no es número', () => {
    expect(() => parseEnv({ WEB_ORIGIN: 'no-es-url' })).toThrow(/WEB_ORIGIN/);
    expect(() => parseEnv({ API_PORT: 'abc' })).toThrow(/API_PORT/);
  });
});
