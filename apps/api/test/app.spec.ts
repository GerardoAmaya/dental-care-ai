import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { apiErrorSchema, healthResponseSchema } from '@dental/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp, initApp } from '../src/app.setup.js';
import { APP_CONFIG } from '../src/config/config.module.js';
import { parseEnv } from '../src/config/env.js';

// La app completa con la misma configuración HTTP que producción. La base
// apunta a un puerto cerrado: estas pruebas no la necesitan y así se prueba
// también el estado degradado.
describe('app', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const config = parseEnv({
      DATABASE_URL: 'postgresql://nadie:nada@127.0.0.1:1/ninguna',
      APP_VERSION: 'test',
      JWT_SECRET: 'x'.repeat(32),
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app, config);
    await initApp(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('/health responde 200 y dice que está degradado si la base no contesta', async () => {
    const response = await request(app.getHttpServer()).get('/health').expect(200);
    const body = healthResponseSchema.parse(response.body);
    expect(body).toMatchObject({ status: 'degraded', checks: { database: 'down' }, version: 'test' });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('/v1/wake responde 204 sin cuerpo, aunque la base no conteste', async () => {
    const response = await request(app.getHttpServer()).get('/v1/wake').expect(204);
    expect(response.text).toBe('');
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('envía las cabeceras de seguridad y no dice qué servidor es', async () => {
    const response = await request(app.getHttpServer()).get('/health');
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['strict-transport-security']).toContain('max-age=63072000');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('responde 404 en JSON fuera de las rutas conocidas', async () => {
    for (const path of ['/', '/v1/no-existe', '/health/x']) {
      const response = await request(app.getHttpServer()).get(path).expect(404);
      expect(apiErrorSchema.parse(response.body)).toEqual({ code: 'not_found' });
    }
  });

  it('rechaza un cuerpo de más de 100 kB con 413', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/no-existe')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ relleno: 'x'.repeat(110_000) }))
      .expect(413);
    expect(response.body).toEqual({ code: 'payload_too_large' });
  });

  it('solo permite CORS al origen de la web', async () => {
    const allowed = await request(app.getHttpServer()).get('/health').set('Origin', 'http://localhost:3000');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    const denied = await request(app.getHttpServer()).get('/health').set('Origin', 'https://otro.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });
});
