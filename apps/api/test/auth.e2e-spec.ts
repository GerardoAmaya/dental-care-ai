import type { INestApplication } from '@nestjs/common';
import { sessionUserSchema } from '@dental/shared';
import request from 'supertest';
import { cookieHeader, cookiesFrom, createTestApp, login, PASSWORD, WEB_ORIGIN } from './support/app.js';

const DEMO = 'demo@dentalcare.test';
const ASSISTANT_A = 'asistente@losvolcanes.test';
const OWNER_A = 'duena@losvolcanes.test';

describe('autenticación (OWASP API2, A07)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('el login correcto devuelve la sesión y cookies HttpOnly, SameSite=Strict', async () => {
    const response = await http()
      .post('/v1/auth/login')
      .send({ email: 'Duena@LosVolcanes.test ', password: PASSWORD })
      .expect(200);
    const user = sessionUserSchema.parse(response.body);
    expect(user).toMatchObject({ email: OWNER_A, role: 'owner', clinic: { name: 'Clínica Dental Los Volcanes' } });
    const cookies = (response.headers['set-cookie'] as unknown as string[]).join('\n');
    expect(cookies).toMatch(/dc_access=[^;]+; Max-Age=900; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Strict/);
    expect(cookies).toMatch(
      /dc_refresh=[^;]+; Max-Age=604800; Path=\/api\/v1\/auth; Expires=[^;]+; HttpOnly; SameSite=Strict/,
    );
    expect(response.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(response.body)).not.toMatch(/password|hash/i);
  });

  it('correo inexistente y contraseña equivocada responden igual', async () => {
    const wrong = await http().post('/v1/auth/login').send({ email: OWNER_A, password: 'equivocada' }).expect(401);
    const unknown = await http()
      .post('/v1/auth/login')
      .send({ email: 'nadie@nada.test', password: 'equivocada' })
      .expect(401);
    expect(wrong.body).toEqual({ code: 'unauthorized' });
    expect(unknown.body).toEqual(wrong.body);
  });

  it('valida el cuerpo con el esquema compartido', async () => {
    const response = await http().post('/v1/auth/login').send({ email: 'no-es-correo', password: '' }).expect(400);
    expect(response.body.code).toBe('invalid_request');
    expect(response.body.issues.map((issue: { path: string }) => issue.path).sort()).toEqual(['email', 'password']);
  });

  it('limita los intentos de login por IP y correo (OWASP API4)', async () => {
    const email = 'fuerza-bruta@nada.test';
    for (let attempt = 0; attempt < 5; attempt++)
      await http().post('/v1/auth/login').send({ email, password: 'x' }).expect(401);
    const blocked = await http().post('/v1/auth/login').send({ email, password: 'x' }).expect(429);
    expect(blocked.body).toEqual({ code: 'rate_limited' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // Otro correo desde la misma IP sigue pudiendo entrar.
    await http().post('/v1/auth/login').send({ email: 'otro@nada.test', password: 'x' }).expect(401);
  });

  it('/me exige sesión y rechaza tokens alterados', async () => {
    await http().get('/v1/auth/me').expect(401);
    const jar = await login(app, ASSISTANT_A);
    await http().get('/v1/auth/me').set('Cookie', cookieHeader(jar, 'dc_access')).expect(200);
    const [header, payload, signature] = jar.dc_access!.split('.');
    // Cambiar el rol en el payload invalida la firma.
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload!, 'base64url').toString()), role: 'owner' }),
    ).toString('base64url');
    await http().get('/v1/auth/me').set('Cookie', `dc_access=${header}.${forged}.${signature}`).expect(401);
    // Algoritmo "none".
    const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    await http().get('/v1/auth/me').set('Cookie', `dc_access=${none}.${payload}.`).expect(401);
    // También por cabecera Authorization.
    await http().get('/v1/auth/me').set('Authorization', `Bearer ${jar.dc_access}`).expect(200);
  });

  it('el refresh rota el token: el viejo deja de servir', async () => {
    const first = await login(app, ASSISTANT_A);
    const rotated = await http().post('/v1/auth/refresh').set('Cookie', cookieHeader(first, 'dc_refresh')).expect(204);
    const second = cookiesFrom(rotated);
    expect(second.dc_refresh).toBeDefined();
    expect(second.dc_refresh).not.toBe(first.dc_refresh);
    await http().get('/v1/auth/me').set('Cookie', cookieHeader(second, 'dc_access')).expect(200);
  });

  it('reusar un refresh token ya usado revoca toda la sesión (detección de robo)', async () => {
    const first = await login(app, ASSISTANT_A);
    const second = cookiesFrom(
      await http().post('/v1/auth/refresh').set('Cookie', cookieHeader(first, 'dc_refresh')).expect(204),
    );
    // El atacante presenta el token viejo: 401 y la familia queda revocada.
    const reuse = await http().post('/v1/auth/refresh').set('Cookie', cookieHeader(first, 'dc_refresh')).expect(401);
    expect((reuse.headers['set-cookie'] as unknown as string[]).join()).toMatch(/dc_refresh=;/);
    // Ni siquiera el token legítimo más nuevo sirve ya.
    await http().post('/v1/auth/refresh').set('Cookie', cookieHeader(second, 'dc_refresh')).expect(401);
  });

  it('dos refrescos simultáneos con el mismo token: como mucho uno gana', async () => {
    const jar = await login(app, OWNER_A);
    const results = await Promise.all(
      [1, 2, 3].map(() => http().post('/v1/auth/refresh').set('Cookie', cookieHeader(jar, 'dc_refresh'))),
    );
    expect(results.filter((result) => result.status === 204).length).toBeLessThanOrEqual(1);
  });

  it('logout revoca el refresh token', async () => {
    const jar = await login(app, OWNER_A);
    await http().post('/v1/auth/logout').set('Cookie', cookieHeader(jar, 'dc_refresh')).expect(204);
    await http().post('/v1/auth/refresh').set('Cookie', cookieHeader(jar, 'dc_refresh')).expect(401);
  });

  it('sin refresh token o con uno inventado responde 401', async () => {
    await http().post('/v1/auth/refresh').expect(401);
    await http().post('/v1/auth/refresh').set('Cookie', 'dc_refresh=inventado').expect(401);
  });

  it('la demo de un clic entra como la dentista ficticia', async () => {
    const response = await http().post('/v1/auth/demo').expect(200);
    expect(sessionUserSchema.parse(response.body)).toMatchObject({ email: DEMO, role: 'dentist' });
  });

  it('la cuenta demo no acepta contraseña: solo entra por el botón de demo', async () => {
    await http().post('/v1/auth/login').send({ email: DEMO, password: PASSWORD }).expect(401);
  });

  it('rechaza peticiones que cambian datos desde otro origen (CSRF)', async () => {
    await http().post('/v1/auth/demo').set('Origin', 'https://atacante.example').expect(403);
    await http().post('/v1/auth/demo').set('Sec-Fetch-Site', 'cross-site').expect(403);
    await http().post('/v1/auth/demo').set('Origin', WEB_ORIGIN).expect(200);
  });
});
