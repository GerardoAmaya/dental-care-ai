import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { createdShareLinkSchema, patientListSchema, patientViewSchema } from '@dental/shared';
import pg from 'pg';
import request from 'supertest';
import { SEED_CLINICS } from '../prisma/seed.js';
import { hashShareToken } from '../src/share/share.service.js';
import { cookieHeader, cookiesFrom, createTestApp, login } from './support/app.js';
import { testUrls } from './support/test-database.js';

const [CLINIC_A] = SEED_CLINICS as [(typeof SEED_CLINICS)[0]];
const SOFIA_BIRTH = '1991-04-12';

// Link del paciente (fase 2): OWASP API1, API2 y API6.
describe('link del paciente', () => {
  let app: INestApplication;
  let dentistA: string;
  let assistantA: string;
  let dentistB: string;
  let sofia: string;
  const http = () => request(app.getHttpServer());
  const verify = (token: string, birthDate: string) =>
    http().post('/v1/public/links/verify').send({ token, birthDate });
  const newLink = async () =>
    createdShareLinkSchema.parse(
      (await http().post(`/v1/patients/${sofia}/share-links`).set('Cookie', dentistA).expect(201)).body,
    );

  beforeAll(async () => {
    // Escala alta: las pruebas verifican muchas veces desde la misma IP.
    app = await createTestApp({ RATE_LIMIT_SCALE: '20' });
    dentistA = cookieHeader(cookiesFrom(await http().post('/v1/auth/demo').expect(200)), 'dc_access');
    assistantA = cookieHeader(await login(app, 'asistente@losvolcanes.test'), 'dc_access');
    dentistB = cookieHeader(await login(app, 'dentista@lagoazul.test'), 'dc_access');
    const list = patientListSchema.parse((await http().get('/v1/patients').set('Cookie', dentistA)).body);
    sofia = list.items.find((patient) => patient.fullName === 'Sofía Hernández Alvarado')!.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('la dentista crea un link; el token sale una sola vez y no se guarda en claro', async () => {
    const link = await newLink();
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const listed = await http().get(`/v1/patients/${sofia}/share-links`).set('Cookie', dentistA).expect(200);
    expect(JSON.stringify(listed.body)).not.toContain(link.token);
    const db = new pg.Client({ connectionString: testUrls().owner });
    await db.connect();
    const { rows } = await db.query('SELECT token_hash FROM share_link WHERE id = $1', [link.id]);
    await db.end();
    expect(rows[0].token_hash).toBe(hashShareToken(link.token));
  });

  it('la asistente no puede mandar links (OWASP API5)', async () => {
    await http().post(`/v1/patients/${sofia}/share-links`).set('Cookie', assistantA).expect(403);
  });

  it('un token inventado da 404, sin decir si existe (enumeración)', async () => {
    const response = await verify(randomBytes(32).toString('base64url'), SOFIA_BIRTH).expect(404);
    expect(response.body).toEqual({ code: 'not_found' });
    await verify('corto', SOFIA_BIRTH).expect(400);
  });

  it('cinco fechas equivocadas bloquean el link, aunque después llegue la correcta', async () => {
    const link = await newLink();
    for (let attempt = 0; attempt < 4; attempt++) await verify(link.token, '2000-01-01').expect(401);
    const locked = await verify(link.token, '2000-01-02').expect(429);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    await verify(link.token, SOFIA_BIRTH).expect(429);
  });

  it('con la fecha correcta el paciente ve solo lo suyo, con una sesión corta y propia', async () => {
    const link = await newLink();
    const opened = await verify(link.token, SOFIA_BIRTH).expect(200);
    const view = patientViewSchema.parse(opened.body);
    expect(view).toMatchObject({ clinicName: CLINIC_A.name, firstName: 'Sofía' });
    expect(view.quote.items).toHaveLength(5);
    expect(JSON.stringify(view)).not.toMatch(/birth|Hernández|email/);
    const cookies = (opened.headers['set-cookie'] as unknown as string[]).join('\n');
    expect(cookies).toMatch(/dc_patient=[^;]+; Max-Age=1800; Path=\/api\/v1\/public; .*HttpOnly; SameSite=Strict/);
    const patientCookie = cookieHeader(cookiesFrom(opened), 'dc_patient');
    await http().get('/v1/public/view').set('Cookie', patientCookie).expect(200);
    // La sesión del paciente no abre la app de la clínica, ni al revés.
    await http().get('/v1/patients').set('Cookie', patientCookie.replace('dc_patient', 'dc_access')).expect(401);
    await http().get('/v1/public/view').set('Cookie', dentistA.replace('dc_access', 'dc_patient')).expect(401);
  });

  it('revocar el link corta la sesión del paciente al instante', async () => {
    const link = await newLink();
    const patientCookie = cookieHeader(cookiesFrom(await verify(link.token, SOFIA_BIRTH).expect(200)), 'dc_patient');
    await http().post(`/v1/share-links/${link.id}/revoke`).set('Cookie', dentistA).expect(204);
    await http().get('/v1/public/view').set('Cookie', patientCookie).expect(410);
    await verify(link.token, SOFIA_BIRTH).expect(410);
  });

  it('un link vencido ya no abre', async () => {
    const link = await newLink();
    const db = new pg.Client({ connectionString: testUrls().owner });
    await db.connect();
    await db.query(
      `UPDATE share_link SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day' WHERE id = $1`,
      [link.id],
    );
    await db.end();
    await verify(link.token, SOFIA_BIRTH).expect(410);
  });

  it('otra clínica no ve ni revoca los links (OWASP API1)', async () => {
    const link = await newLink();
    await http().get(`/v1/patients/${sofia}/share-links`).set('Cookie', dentistB).expect(404);
    await http().post(`/v1/share-links/${link.id}/revoke`).set('Cookie', dentistB).expect(404);
  });

  it('en la base, un hash de token solo ve su propia fila', async () => {
    const a = await newLink();
    await newLink();
    const db = new pg.Client({ connectionString: testUrls().app });
    await db.connect();
    try {
      expect((await db.query('SELECT count(*)::int AS n FROM share_link')).rows[0].n).toBe(0);
      await db.query('BEGIN');
      await db.query(`SELECT set_config('app.share_token_hash', $1, true)`, [hashShareToken(a.token)]);
      const { rows } = await db.query('SELECT id FROM share_link');
      expect(rows).toEqual([{ id: a.id }]);
      // Con el hash no se ven pacientes: hace falta fijar la clínica.
      expect((await db.query('SELECT count(*)::int AS n FROM patient')).rows[0].n).toBe(0);
      await db.query('ROLLBACK');
    } finally {
      await db.end();
    }
  });
});
