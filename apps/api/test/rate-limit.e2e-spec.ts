import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { createTestApp } from './support/app.js';
import { testUrls } from './support/test-database.js';

// Límite compartido (RATE_LIMIT_STORE=database): dos instancias de la API
// contra la misma base cuentan juntas, como dos instancias de Cloud Run.
describe('límite de peticiones compartido entre instancias', () => {
  let first: INestApplication;
  let second: INestApplication;

  beforeAll(async () => {
    first = await createTestApp({ RATE_LIMIT_STORE: 'database' });
    second = await createTestApp({ RATE_LIMIT_STORE: 'database' });
  });

  afterAll(async () => {
    await first.close();
    await second.close();
  });

  it('cinco intentos repartidos entre dos instancias agotan el mismo cupo', async () => {
    // Un correo que no existe: cada intento da 401 hasta que el límite manda.
    const email = `nadie-${randomUUID()}@ejemplo.test`;
    const attempt = (app: INestApplication) =>
      request(app.getHttpServer()).post('/v1/auth/login').send({ email, password: 'contraseña-equivocada' });
    for (const app of [first, second, first, second, first]) await attempt(app).expect(401);
    // Por separado, cada instancia llevaría 3 y 2: el sexto se bloquea igual.
    const blocked = await attempt(second).expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('la base guarda solo huellas: ni la IP ni el correo en claro', async () => {
    const owner = new pg.Client({ connectionString: testUrls().owner });
    const app = new pg.Client({ connectionString: testUrls().app });
    await owner.connect();
    await app.connect();
    try {
      const { rows } = await owner.query<{ plain: number }>(
        "SELECT count(*)::int AS plain FROM rate_limit_hit WHERE key_hash !~ '^[0-9a-f]{64}$'",
      );
      expect(rows[0]!.plain).toBe(0);
      // La API no lee la tabla: solo llama la función.
      await expect(app.query('SELECT * FROM rate_limit_hit')).rejects.toThrow(/permission denied/);
    } finally {
      await owner.end();
      await app.end();
    }
  });
});
