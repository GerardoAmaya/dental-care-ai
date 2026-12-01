import type { INestApplication } from '@nestjs/common';
import { patientListSchema, radiographResultSchema, radiographSampleSchema } from '@dental/shared';
import request from 'supertest';
import { cookieHeader, cookiesFrom, createTestApp, login } from './support/app.js';

// Radiografía con IA (fase 7) con el intérprete de pruebas, que no ve
// imágenes: se prueba el flujo, la validación y el aislamiento, no la lectura
// (esa se mide con scripts/eval-radiograph.ts contra el modelo real).
describe('radiografía con IA', () => {
  let app: INestApplication;
  let dentistA: string;
  let dentistB: string;
  let sofia: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp({ AI_PROVIDER: 'fake' });
    dentistA = cookieHeader(cookiesFrom(await http().post('/v1/auth/demo').expect(200)), 'dc_access');
    dentistB = cookieHeader(await login(app, 'dentista@lagoazul.test'), 'dc_access');
    const list = patientListSchema.parse((await http().get('/v1/patients').set('Cookie', dentistA)).body);
    sofia = list.items.find((patient) => patient.fullName === 'Sofía Hernández Alvarado')!.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('genera una panorámica de ejemplo y la analiza sin registrar nada', async () => {
    const sample = radiographSampleSchema.parse(
      (await http().post(`/v1/patients/${sofia}/radiograph/sample`).set('Cookie', dentistA).expect(200)).body,
    );
    expect(sample.hidden.length).toBeGreaterThan(0);
    const before = (await http().get(`/v1/patients/${sofia}/chart`).set('Cookie', dentistA)).body.events.length;
    const result = radiographResultSchema.parse(
      (
        await http()
          .post(`/v1/patients/${sofia}/radiograph/analyze`)
          .set('Cookie', dentistA)
          .send({ image: sample.image, hidden: sample.hidden })
          .expect(200)
      ).body,
    );
    expect(result.score).toMatchObject({ hidden: sample.hidden.length, found: 0, falseAlarms: 0 });
    const after = (await http().get(`/v1/patients/${sofia}/chart`).set('Cookie', dentistA)).body.events.length;
    expect(after).toBe(before);
  });

  it('rechaza lo que no es una imagen PNG o JPEG', async () => {
    await http()
      .post(`/v1/patients/${sofia}/radiograph/analyze`)
      .set('Cookie', dentistA)
      .send({ image: `data:image/png;base64,${Buffer.from('no soy una imagen').toString('base64')}` })
      .expect(400);
  });

  it('otra clínica no genera ni analiza radiografías de este paciente (BOLA)', async () => {
    await http().post(`/v1/patients/${sofia}/radiograph/sample`).set('Cookie', dentistB).expect(404);
    const sample = radiographSampleSchema.parse(
      (await http().post(`/v1/patients/${sofia}/radiograph/sample`).set('Cookie', dentistA)).body,
    );
    await http()
      .post(`/v1/patients/${sofia}/radiograph/analyze`)
      .set('Cookie', dentistB)
      .send({ image: sample.image })
      .expect(404);
  });

  it('una imagen de más de 3 MB no entra', async () => {
    const big = `data:image/jpeg;base64,${Buffer.alloc(3_200_000, 1).toString('base64')}`;
    const response = await http()
      .post(`/v1/patients/${sofia}/radiograph/analyze`)
      .set('Cookie', dentistA)
      .send({ image: big });
    expect([400, 413]).toContain(response.status);
  });
});
