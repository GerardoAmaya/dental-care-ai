import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  chartSchema,
  patientListSchema,
  priceListSchema,
  quoteSchema,
  visitSchema,
  type FindingOp,
} from '@dental/shared';
import pg from 'pg';
import request from 'supertest';
import { SEED_CLINICS } from '../prisma/seed.js';
import { cookieHeader, cookiesFrom, createTestApp, login } from './support/app.js';
import { testUrls } from './support/test-database.js';

const [CLINIC_A, CLINIC_B] = SEED_CLINICS as [(typeof SEED_CLINICS)[0], (typeof SEED_CLINICS)[0]];

// Núcleo clínico (fase 1): odontograma como eventos, presupuesto y precios.
describe('núcleo clínico', () => {
  let app: INestApplication;
  let dentistA: string;
  let assistantA: string;
  let ownerA: string;
  let dentistB: string;
  let sofia: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    dentistA = cookieHeader(cookiesFrom(await http().post('/v1/auth/demo').expect(200)), 'dc_access');
    assistantA = cookieHeader(await login(app, 'asistente@losvolcanes.test'), 'dc_access');
    ownerA = cookieHeader(await login(app, 'duena@losvolcanes.test'), 'dc_access');
    dentistB = cookieHeader(await login(app, 'dentista@lagoazul.test'), 'dc_access');
    const list = patientListSchema.parse((await http().get('/v1/patients').set('Cookie', dentistA).expect(200)).body);
    sofia = list.items.find((patient) => patient.fullName === 'Sofía Hernández Alvarado')!.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('el odontograma sembrado trae estado, historial con autor y la consulta', async () => {
    const chart = chartSchema.parse(
      (await http().get(`/v1/patients/${sofia}/chart`).set('Cookie', dentistA).expect(200)).body,
    );
    expect(chart.findings).toHaveLength(7);
    expect(chart.events).toHaveLength(7);
    expect(chart.events[0]!.authorName).toBe('Dra. Ana Lucía Ramírez');
    expect(chart.visits).toHaveLength(1);
  });

  it('el presupuesto cobra solo lo pendiente con los precios de la clínica', async () => {
    const quote = quoteSchema.parse(
      (await http().get(`/v1/patients/${sofia}/quote`).set('Cookie', dentistA).expect(200)).body,
    );
    // Resina 16 y 24, endodoncia y corona 36, implante 46.
    expect(quote.totalCents).toBe(4500 + 4500 + 18000 + 32000 + 95000);
    expect(quote.items).toHaveLength(5);
    expect(quote.missingPrices).toEqual([]);
  });

  describe('registrar hallazgos', () => {
    let patientId: string;
    let visitId: string;

    beforeAll(async () => {
      const created = await http()
        .post('/v1/patients')
        .set('Cookie', assistantA)
        .send({ fullName: 'Paciente de Prueba', birthDate: '1990-05-05' })
        .expect(201);
      patientId = created.body.id;
      visitId = visitSchema.parse(
        (await http().post(`/v1/patients/${patientId}/visits`).set('Cookie', assistantA).expect(201)).body,
      ).id;
    });

    const caries11: FindingOp = {
      op: 'record',
      finding: { scope: 'surface', tooth: 11, surface: 'buccal', condition: 'caries', status: 'diagnosis' },
    };

    it('la asistente registra un lote y repetirlo no duplica nada', async () => {
      const batch = { visitId, batchId: randomUUID(), ops: [caries11] };
      const first = chartSchema.parse(
        (await http().post(`/v1/patients/${patientId}/findings`).set('Cookie', assistantA).send(batch).expect(201))
          .body,
      );
      const again = chartSchema.parse(
        (await http().post(`/v1/patients/${patientId}/findings`).set('Cookie', assistantA).send(batch).expect(201))
          .body,
      );
      expect(first.findings).toHaveLength(1);
      expect(again.events).toHaveLength(first.events.length);
    });

    it('quitar un hallazgo lo saca del estado pero queda en el historial', async () => {
      const removal = {
        visitId,
        batchId: randomUUID(),
        ops: [{ op: 'remove', key: { scope: 'surface', tooth: 11, surface: 'buccal', condition: 'caries' } }],
      };
      const chart = chartSchema.parse(
        (await http().post(`/v1/patients/${patientId}/findings`).set('Cookie', dentistA).send(removal).expect(201))
          .body,
      );
      expect(chart.findings).toEqual([]);
      expect(chart.events.map((event) => event.op.op)).toEqual(['remove', 'record']);
    });

    it('rechaza operaciones fuera del dominio', async () => {
      const bad = {
        visitId,
        batchId: randomUUID(),
        ops: [
          {
            op: 'record',
            finding: { scope: 'surface', tooth: 11, surface: 'buccal', condition: 'crown', status: 'planned' },
          },
        ],
      };
      await http().post(`/v1/patients/${patientId}/findings`).set('Cookie', dentistA).send(bad).expect(400);
      const badTooth = {
        visitId,
        batchId: randomUUID(),
        ops: [{ op: 'record', finding: { scope: 'tooth', tooth: 19, condition: 'crown', status: 'planned' } }],
      };
      await http().post(`/v1/patients/${patientId}/findings`).set('Cookie', dentistA).send(badTooth).expect(400);
    });

    it('un batchId ya usado para otro paciente da conflicto', async () => {
      const batchId = randomUUID();
      await http()
        .post(`/v1/patients/${patientId}/findings`)
        .set('Cookie', dentistA)
        .send({ visitId, batchId, ops: [caries11] })
        .expect(201);
      const sofiaVisit = chartSchema.parse(
        (await http().get(`/v1/patients/${sofia}/chart`).set('Cookie', dentistA)).body,
      ).visits[0]!.id;
      await http()
        .post(`/v1/patients/${sofia}/findings`)
        .set('Cookie', dentistA)
        .send({ visitId: sofiaVisit, batchId, ops: [caries11] })
        .expect(409);
    });

    it('la visita debe ser del mismo paciente', async () => {
      const sofiaVisit = chartSchema.parse(
        (await http().get(`/v1/patients/${sofia}/chart`).set('Cookie', dentistA)).body,
      ).visits[0]!.id;
      await http()
        .post(`/v1/patients/${patientId}/findings`)
        .set('Cookie', dentistA)
        .send({ visitId: sofiaVisit, batchId: randomUUID(), ops: [caries11] })
        .expect(404);
    });
  });

  describe('precios (OWASP API5)', () => {
    it('todos leen la lista; solo el dueño la cambia', async () => {
      priceListSchema.parse((await http().get('/v1/prices').set('Cookie', assistantA).expect(200)).body);
      const update = { items: [{ treatment: 'resin', priceCents: 5000 }] };
      await http().put('/v1/prices').set('Cookie', dentistA).send(update).expect(403);
      await http().put('/v1/prices').set('Cookie', assistantA).send(update).expect(403);
      const prices = priceListSchema.parse(
        (await http().put('/v1/prices').set('Cookie', ownerA).send(update).expect(200)).body,
      );
      expect(prices.items.find((item) => item.treatment === 'resin')!.priceCents).toBe(5000);
      const quote = quoteSchema.parse((await http().get(`/v1/patients/${sofia}/quote`).set('Cookie', dentistA)).body);
      expect(quote.totalCents).toBe(5000 + 5000 + 18000 + 32000 + 95000);
    });

    it('cambiar precios en una clínica no toca la otra', async () => {
      const pricesB = priceListSchema.parse((await http().get('/v1/prices').set('Cookie', dentistB).expect(200)).body);
      expect(pricesB.items.find((item) => item.treatment === 'resin')!.priceCents).toBe(CLINIC_B.prices.resin);
    });
  });

  describe('aislamiento entre clínicas (OWASP API1)', () => {
    it('otra clínica no ve ni escribe el odontograma, ni el presupuesto', async () => {
      await http().get(`/v1/patients/${sofia}/chart`).set('Cookie', dentistB).expect(404);
      await http().get(`/v1/patients/${sofia}/quote`).set('Cookie', dentistB).expect(404);
      await http().post(`/v1/patients/${sofia}/visits`).set('Cookie', dentistB).expect(404);
      const visitId = chartSchema.parse((await http().get(`/v1/patients/${sofia}/chart`).set('Cookie', dentistA)).body)
        .visits[0]!.id;
      const op = { op: 'record', finding: { scope: 'tooth', tooth: 11, condition: 'crown', status: 'planned' } };
      await http()
        .post(`/v1/patients/${sofia}/findings`)
        .set('Cookie', dentistB)
        .send({ visitId, batchId: randomUUID(), ops: [op] })
        .expect(404);
    });
  });

  describe('en la base', () => {
    it('el rol de la API no puede cambiar ni borrar eventos', async () => {
      const db = new pg.Client({ connectionString: testUrls().app });
      await db.connect();
      try {
        await db.query('BEGIN');
        await db.query(`SELECT set_config('app.clinic_id', $1, true)`, [CLINIC_A.id]);
        await expect(db.query(`UPDATE finding_event SET status = 'done'`)).rejects.toThrow(/permission denied/);
        await db.query('ROLLBACK');
      } finally {
        await db.end();
      }
    });

    it('ni el dueño puede cambiar o borrar un evento (trigger)', async () => {
      const db = new pg.Client({ connectionString: testUrls().owner });
      await db.connect();
      try {
        await expect(db.query(`UPDATE finding_event SET status = 'done' WHERE id = 1`)).rejects.toThrow(/solo alta/);
        await expect(db.query('DELETE FROM finding_event WHERE id = 1')).rejects.toThrow(/solo alta/);
      } finally {
        await db.end();
      }
    });

    it('una visita no puede apuntar a un paciente de otra clínica, ni siquiera saltando RLS', async () => {
      const db = new pg.Client({ connectionString: testUrls().owner });
      await db.connect();
      try {
        const { rows } = await db.query(`SELECT id FROM patient WHERE clinic_id = $1 LIMIT 1`, [CLINIC_B.id]);
        const { rows: users } = await db.query(`SELECT id FROM "user" WHERE clinic_id = $1 LIMIT 1`, [CLINIC_A.id]);
        await expect(
          db.query(`INSERT INTO visit (id, clinic_id, patient_id, dentist_id) VALUES (gen_random_uuid(), $1, $2, $3)`, [
            CLINIC_A.id,
            rows[0].id,
            users[0].id,
          ]),
        ).rejects.toThrow(/visit_patient_fkey/);
      } finally {
        await db.end();
      }
    });
  });
});
