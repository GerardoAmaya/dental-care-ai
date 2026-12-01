import type { INestApplication } from '@nestjs/common';
import { dashboardSchema, diffFindings, patientListSchema, timelineSchema } from '@dental/shared';
import request from 'supertest';
import { cookieHeader, cookiesFrom, createTestApp, login } from './support/app.js';

// Fase 5: línea de tiempo desde los eventos y panel de la clínica, sobre la
// historia sembrada de José Antonio Martínez (prisma/seed.ts).
describe('línea de tiempo y panel', () => {
  let app: INestApplication;
  let dentistA: string;
  let assistantA: string;
  let ownerB: string;
  let jose: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    dentistA = cookieHeader(cookiesFrom(await http().post('/v1/auth/demo').expect(200)), 'dc_access');
    assistantA = cookieHeader(await login(app, 'asistente@losvolcanes.test'), 'dc_access');
    ownerB = cookieHeader(await login(app, 'dueno@lagoazul.test'), 'dc_access');
    const list = patientListSchema.parse((await http().get('/v1/patients').set('Cookie', dentistA)).body);
    jose = list.items.find((patient) => patient.fullName === 'José Antonio Martínez')!.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('la boca de cada consulta sale de los eventos, en orden', async () => {
    const timeline = timelineSchema.parse(
      (await http().get(`/v1/patients/${jose}/timeline`).set('Cookie', assistantA).expect(200)).body,
    );
    expect(timeline.visits.map((visit) => visit.changes)).toEqual([5, 4, 1]);
    const [first, second, third] = timeline.visits as [
      (typeof timeline.visits)[0],
      (typeof timeline.visits)[0],
      (typeof timeline.visits)[0],
    ];
    expect(first.visitedOn < second.visitedOn && second.visitedOn < third.visitedOn).toBe(true);
    // Entre la primera y la segunda: la caries de la 46 se trató con resina y
    // la endodoncia de la 36 pasó a realizada.
    const changes = diffFindings(first.findings, second.findings).map((change) =>
      change.kind === 'status'
        ? `${change.finding.tooth}:${change.finding.condition}:${change.from}->${change.finding.status}`
        : `${change.kind}:${change.finding.tooth}:${change.finding.condition}`,
    );
    expect(changes).toEqual(['added:36:crown', '36:root_canal:planned->done', 'removed:46:caries', 'added:46:resin']);
  });

  it('otra clínica no ve la línea de tiempo (BOLA)', async () => {
    await http().get(`/v1/patients/${jose}/timeline`).set('Cookie', ownerB).expect(404);
  });

  it('el panel cuenta aceptación, dinero pendiente y a quién recordar', async () => {
    const dashboard = dashboardSchema.parse(
      (await http().get('/v1/clinic/dashboard').set('Cookie', dentistA).expect(200)).body,
    );
    // Lo sembrado: 4 ítems propuestos, 3 aceptados; corona 36 y resina 26
    // aceptadas sin hacer ($365), de las que la resina ya está pagada ($45).
    // Otras pruebas pueden sumar etapas a la clínica: se comprueba lo mínimo.
    expect(dashboard.acceptance.proposed).toBeGreaterThanOrEqual(4);
    expect(dashboard.acceptedNotDoneCents).toBeGreaterThanOrEqual(36_500);
    expect(dashboard.paidNotDoneCents).toBeGreaterThanOrEqual(4_500);
    const reminder = dashboard.reminders.find((item) => item.patientId === jose);
    expect(reminder).toMatchObject({ daysSince: 35, pendingCount: 3 });
    // Sofía tuvo consulta hoy: no se le recuerda.
    expect(dashboard.reminders.some((item) => item.fullName.startsWith('Sofía'))).toBe(false);
  });

  it('cada clínica ve solo lo suyo y la asistente no ve el dinero', async () => {
    await http().get('/v1/clinic/dashboard').set('Cookie', assistantA).expect(403);
    const other = dashboardSchema.parse(
      (await http().get('/v1/clinic/dashboard').set('Cookie', ownerB).expect(200)).body,
    );
    // La otra clínica no tiene actividad: meses en cero y sin planes abiertos.
    expect(other.months).toHaveLength(12);
    expect(other.months.every((month) => month.visits === 0 && month.collectedCents === 0)).toBe(true);
    expect(other).toEqual({
      months: other.months,
      openPlans: [],
      acceptance: { proposed: 0, accepted: 0, rate: null },
      acceptedNotDoneCents: 0,
      paidNotDoneCents: 0,
      reminders: [],
    });
  });
});
