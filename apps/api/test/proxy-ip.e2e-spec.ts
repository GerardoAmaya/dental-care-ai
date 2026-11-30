import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './support/app.js';

const PROXY_SECRET = 'proxy-secret-for-tests-0123456789abcdef';

// Límite de peticiones con la IP que manda el proxy de la web (pentest
// 2026-11-29). App propia: el límite vive en memoria y no se mezcla con otras.
describe('IP del visitante detrás del proxy de la web', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const viaProxy = (ip: string, key = PROXY_SECRET) =>
    http().post('/v1/auth/demo').set('x-client-ip', ip).set('x-proxy-key', key);

  beforeAll(async () => {
    app = await createTestApp({ PROXY_SHARED_SECRET: PROXY_SECRET });
  });

  afterAll(async () => {
    await app.close();
  });

  it('cada visitante tiene su propio cupo aunque todos lleguen desde la web', async () => {
    for (let i = 0; i < 10; i++) await viaProxy('198.51.100.1').expect(200);
    await viaProxy('198.51.100.1').expect(429);
    // Otro visitante detrás de la misma web no queda bloqueado.
    await viaProxy('198.51.100.2').expect(200);
  });

  it('sin la llave, la cabecera x-client-ip no cuenta: no sirve para evadir el límite', async () => {
    for (let i = 0; i < 10; i++) await viaProxy(`203.0.113.${i}`, 'llave-falsa-de-32-caracteres-xxxxxx').expect(200);
    await viaProxy('203.0.113.99', 'llave-falsa-de-32-caracteres-xxxxxx').expect(429);
  });

  it('cambiar de correo no evade el tope de login por IP', async () => {
    const attempts = [];
    for (let i = 0; i < 30; i++)
      attempts.push(
        await http()
          .post('/v1/auth/login')
          .send({ email: `rota${i}@nada.test`, password: 'x' }),
      );
    expect(attempts.every((response) => response.status === 401)).toBe(true);
    await http().post('/v1/auth/login').send({ email: 'rota-final@nada.test', password: 'x' }).expect(429);
  });
});
