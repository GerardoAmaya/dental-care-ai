import { createHash, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  checkoutSchema,
  createdShareLinkSchema,
  keyOf,
  keyString,
  patientPlanSchema,
  treatmentPlanSchema,
  visitSchema,
  type FindingOp,
} from '@dental/shared';
import forge from 'node-forge';
import pg from 'pg';
import Stripe from 'stripe';
import request from 'supertest';
import { cookieHeader, cookiesFrom, createTestApp, login } from './support/app.js';
import { testUrls } from './support/test-database.js';

// PNG de 1x1: basta para probar el trazo de la firma.
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function binary(response: request.Response, done: (error: Error | null, body: Buffer) => void) {
  const stream = response as unknown as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  stream.on('data', (chunk: Buffer) => chunks.push(chunk));
  stream.on('end', () => done(null, Buffer.concat(chunks)));
}

// Comprueba el sello PAdES sin la librería que lo hizo: el resumen firmado
// (messageDigest) debe ser el SHA-256 de los bytes cubiertos por /ByteRange.
function sealMatches(pdf: Buffer): boolean {
  const text = pdf.toString('latin1');
  const range = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(text);
  if (!range) return false;
  const [a, b, c, d] = range.slice(1).map(Number) as [number, number, number, number];
  const signed = Buffer.concat([pdf.subarray(a, a + b), pdf.subarray(c, c + d)]);
  const hex = text.slice(a + b + 1, c - 1).replace(/0+$/, '');
  const message = forge.pkcs7.messageFromAsn1(
    forge.asn1.fromDer(forge.util.hexToBytes(hex.length % 2 ? `${hex}0` : hex)),
  ) as unknown as { rawCapture: { authenticatedAttributes: forge.asn1.Asn1[] } };
  const digestAttribute = message.rawCapture.authenticatedAttributes.find(
    (attribute) =>
      forge.asn1.derToOid((attribute.value as forge.asn1.Asn1[])[0]!.value as string) === forge.pki.oids.messageDigest,
  );
  const value = ((digestAttribute!.value as forge.asn1.Asn1[])[1]!.value as forge.asn1.Asn1[])[0]!.value as string;
  return Buffer.from(value, 'binary').equals(createHash('sha256').update(signed).digest());
}

async function patientWithPlan(app: INestApplication, dentist: string) {
  const http = () => request(app.getHttpServer());
  const patientId = (
    await http()
      .post('/v1/patients')
      .set('Cookie', dentist)
      .send({ fullName: `Paciente Etapas ${randomUUID().slice(0, 6)}`, birthDate: '1980-02-02' })
      .expect(201)
  ).body.id as string;
  const visitId = visitSchema.parse(
    (await http().post(`/v1/patients/${patientId}/visits`).set('Cookie', dentist).expect(201)).body,
  ).id;
  const ops: FindingOp[] = [
    {
      op: 'record',
      finding: { scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries', status: 'diagnosis' },
    },
    { op: 'record', finding: { scope: 'tooth', tooth: 36, condition: 'crown', status: 'planned' } },
    {
      op: 'record',
      finding: { scope: 'surface', tooth: 17, surface: 'occlusal', condition: 'sealant', status: 'planned' },
    },
  ];
  await http()
    .post(`/v1/patients/${patientId}/findings`)
    .set('Cookie', dentist)
    .send({ visitId, batchId: randomUUID(), ops })
    .expect(201);
  const token = createdShareLinkSchema.parse(
    (await http().post(`/v1/patients/${patientId}/share-links`).set('Cookie', dentist).expect(201)).body,
  ).token;
  const verified = await http().post('/v1/public/links/verify').send({ token, birthDate: '1980-02-02' }).expect(200);
  return { patientId, visitId, patient: cookieHeader(cookiesFrom(verified), 'dc_patient') };
}

const CARIES_16 = keyString(keyOf({ scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries' }));
const CROWN_36 = keyString(keyOf({ scope: 'tooth', tooth: 36, condition: 'crown' }));
const SEALANT_17 = keyString(keyOf({ scope: 'surface', tooth: 17, surface: 'occlusal', condition: 'sealant' }));

// Fase 4: etapas, consentimiento firmado y pago con el proveedor de pruebas.
describe('etapas, consentimiento y pago', () => {
  let app: INestApplication;
  let dentistA: string;
  let assistantA: string;
  let ownerA: string;
  let dentistB: string;
  let patientId: string;
  let patient: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp({ PAYMENT_PROVIDER: 'fake' });
    dentistA = cookieHeader(cookiesFrom(await http().post('/v1/auth/demo').expect(200)), 'dc_access');
    assistantA = cookieHeader(await login(app, 'asistente@losvolcanes.test'), 'dc_access');
    ownerA = cookieHeader(await login(app, 'duena@losvolcanes.test'), 'dc_access');
    dentistB = cookieHeader(await login(app, 'dentista@lagoazul.test'), 'dc_access');
    ({ patientId, patient } = await patientWithPlan(app, dentistA));
  });

  afterAll(async () => {
    await app.close();
  });

  it('el plan empieza con todo el presupuesto sin etapa', async () => {
    const plan = treatmentPlanSchema.parse(
      (await http().get(`/v1/patients/${patientId}/plan`).set('Cookie', assistantA).expect(200)).body,
    );
    expect(plan.stages).toEqual([]);
    expect(plan.unassigned.map((item) => item.key).sort()).toEqual([CARIES_16, CROWN_36, SEALANT_17].sort());
    expect(plan.payments).toBe(true);
  });

  it('solo dueño y dentista arman etapas; un ítem no entra a dos etapas ni uno inventado', async () => {
    await http()
      .post(`/v1/patients/${patientId}/plan/stages`)
      .set('Cookie', assistantA)
      .send({ name: 'Urgente', keys: [CARIES_16] })
      .expect(403);
    const plan = treatmentPlanSchema.parse(
      (
        await http()
          .post(`/v1/patients/${patientId}/plan/stages`)
          .set('Cookie', dentistA)
          .send({ name: 'Urgente', keys: [CARIES_16] })
          .expect(201)
      ).body,
    );
    expect(plan.stages).toHaveLength(1);
    expect(plan.stages[0]).toMatchObject({ name: 'Urgente', status: 'proposed', totalCents: 4500 });
    expect(plan.unassigned.map((item) => item.key).sort()).toEqual([CROWN_36, SEALANT_17].sort());
    await http()
      .post(`/v1/patients/${patientId}/plan/stages`)
      .set('Cookie', dentistA)
      .send({ name: 'Otra', keys: [CARIES_16] })
      .expect(400);
    await http()
      .post(`/v1/patients/${patientId}/plan/stages`)
      .set('Cookie', dentistA)
      .send({ name: 'Otra', keys: ['48:-:implant'] })
      .expect(400);
  });

  // Con el sellante: ninguna otra prueba lo cotiza, así cambiar su precio no
  // afecta a las demás.
  it('el precio queda como estaba al armar la etapa aunque cambie la lista', async () => {
    const created = treatmentPlanSchema.parse(
      (
        await http()
          .post(`/v1/patients/${patientId}/plan/stages`)
          .set('Cookie', dentistA)
          .send({ name: 'Prevención', keys: [SEALANT_17] })
          .expect(201)
      ).body,
    );
    const before = created.stages.find((stage) => stage.name === 'Prevención')!.totalCents;
    await http()
      .put('/v1/prices')
      .set('Cookie', ownerA)
      .send({ items: [{ treatment: 'sealant', priceCents: before + 1000 }] })
      .expect(200);
    try {
      const plan = patientPlanSchema.parse(
        (await http().get('/v1/public/plan').set('Cookie', patient).expect(200)).body,
      );
      expect(plan.stages.find((stage) => stage.name === 'Prevención')!.totalCents).toBe(before);
    } finally {
      await http()
        .put('/v1/prices')
        .set('Cookie', ownerA)
        .send({ items: [{ treatment: 'sealant', priceCents: before }] })
        .expect(200);
    }
  });

  it('otra clínica no ve el plan; sin la cookie del link, el paciente no entra', async () => {
    await http().get(`/v1/patients/${patientId}/plan`).set('Cookie', dentistB).expect(404);
    await http().get('/v1/public/plan').expect(401);
    // La sesión de la clínica no sirve como sesión del paciente.
    await http().get('/v1/public/plan').set('Cookie', dentistA).expect(401);
  });

  it('no se paga lo que no está firmado', async () => {
    const plan = patientPlanSchema.parse((await http().get('/v1/public/plan').set('Cookie', patient)).body);
    await http()
      .post(`/v1/public/plan-stages/${plan.stages[0]!.id}/checkout`)
      .set('Cookie', patient)
      .send({ idempotencyKey: randomUUID(), locale: 'es' })
      .expect(409);
  });

  it('firma: rechaza un trazo que no es PNG, sella el PDF y no deja firmar dos veces', async () => {
    const stageId = patientPlanSchema.parse((await http().get('/v1/public/plan').set('Cookie', patient)).body)
      .stages[0]!.id;
    const sign = (signature: string) =>
      http()
        .post(`/v1/public/plan-stages/${stageId}/consent`)
        .set('Cookie', patient)
        .send({ signerName: 'Paciente Etapas', signature, accept: true, locale: 'es' });
    await sign(`data:image/png;base64,${Buffer.from('no soy un png').toString('base64')}`).expect(400);
    // Un PNG diminuto que declara 8000x8000: se rechaza sin decodificarlo
    // (revisión de seguridad del 30 de noviembre de 2026).
    const bomb = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bomb, 0);
    bomb.writeUInt32BE(13, 8);
    bomb.write('IHDR', 12, 'latin1');
    bomb.writeUInt32BE(8000, 16);
    bomb.writeUInt32BE(8000, 20);
    await sign(`data:image/png;base64,${bomb.toString('base64')}`).expect(400);
    const plan = patientPlanSchema.parse((await sign(SIGNATURE).expect(200)).body);
    expect(plan.stages[0]!.status).toBe('accepted');
    expect(plan.stages[0]!.consent?.signerName).toBe('Paciente Etapas');
    await sign(SIGNATURE).expect(409);

    const pdf = (
      await http()
        .get(`/v1/public/plan-stages/${stageId}/consent`)
        .set('Cookie', patient)
        .buffer(true)
        .parse(binary)
        .expect('Content-Type', 'application/pdf')
        .expect(200)
    ).body as Buffer;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(createHash('sha256').update(pdf).digest('hex')).toBe(plan.stages[0]!.consent!.sha256);
    expect(sealMatches(pdf)).toBe(true);
    // Un byte cambiado dentro de lo firmado rompe el sello.
    const tampered = Buffer.from(pdf);
    // Byte 400: dentro del primer tramo firmado (el encabezado y los objetos).
    tampered[400] = tampered[400]! ^ 0x01;
    expect(sealMatches(tampered)).toBe(false);

    // La clínica descarga el mismo documento; otra clínica no.
    const staff = await http()
      .get(`/v1/plan-stages/${stageId}/consent`)
      .set('Cookie', assistantA)
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect((staff.body as Buffer).equals(pdf)).toBe(true);
    await http().get(`/v1/plan-stages/${stageId}/consent`).set('Cookie', dentistB).expect(404);
  });

  it('pago idempotente: el mismo intento no cobra dos veces y una etapa pagada no se retira', async () => {
    const stageId = patientPlanSchema.parse((await http().get('/v1/public/plan').set('Cookie', patient)).body)
      .stages[0]!.id;
    const key = randomUUID();
    const pay = () =>
      http()
        .post(`/v1/public/plan-stages/${stageId}/checkout`)
        .set('Cookie', patient)
        .send({ idempotencyKey: key, locale: 'es' })
        .expect(200);
    expect(checkoutSchema.parse((await pay()).body).url).toBeNull();
    expect(checkoutSchema.parse((await pay()).body).url).toBeNull();
    const plan = treatmentPlanSchema.parse(
      (await http().get(`/v1/patients/${patientId}/plan`).set('Cookie', dentistA)).body,
    );
    expect(plan.stages[0]!.status).toBe('paid');
    const owner = new pg.Client({ connectionString: testUrls().owner });
    await owner.connect();
    try {
      const { rows } = await owner.query(
        "SELECT count(*)::int AS n FROM payment WHERE stage_id = $1 AND status = 'succeeded'",
        [stageId],
      );
      expect(rows[0].n).toBe(1);
      // Ni el dueño de las tablas devuelve una etapa pagada a propuesta, ni
      // cambia un consentimiento.
      await expect(owner.query("UPDATE plan_stage SET status = 'proposed' WHERE id = $1", [stageId])).rejects.toThrow(
        /no permitida/,
      );
      await expect(owner.query("UPDATE consent SET signer_name = 'Otro'")).rejects.toThrow(/solo alta/);
    } finally {
      await owner.end();
    }
    await http().post(`/v1/plan-stages/${stageId}/withdraw`).set('Cookie', dentistA).expect(409);
  });

  it('una etapa propuesta se retira y sus ítems vuelven a quedar libres', async () => {
    const created = treatmentPlanSchema.parse(
      (
        await http()
          .post(`/v1/patients/${patientId}/plan/stages`)
          .set('Cookie', dentistA)
          .send({ name: 'Restauración', keys: [CROWN_36] })
          .expect(201)
      ).body,
    );
    const stage = created.stages.find((candidate) => candidate.name === 'Restauración')!;
    const plan = treatmentPlanSchema.parse(
      (await http().post(`/v1/plan-stages/${stage.id}/withdraw`).set('Cookie', dentistA).expect(200)).body,
    );
    expect(plan.stages.find((candidate) => candidate.id === stage.id)!.status).toBe('withdrawn');
    expect(plan.unassigned.map((item) => item.key)).toEqual([CROWN_36]);
    // El paciente no ve lo retirado.
    const view = patientPlanSchema.parse((await http().get('/v1/public/plan').set('Cookie', patient)).body);
    expect(view.stages.map((candidate) => candidate.name)).toEqual(['Urgente', 'Prevención']);
  });

  it('con el proveedor de pruebas no hay webhook que aceptar', async () => {
    await http()
      .post('/v1/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', 't=1,v1=abc')
      .send('{"id":"evt"}')
      .expect(400);
  });
});

describe('webhook de Stripe', () => {
  const WEBHOOK_SECRET = 'whsec_test_only_for_e2e';
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const stripe = new Stripe('sk_test_dummy');

  beforeAll(async () => {
    app = await createTestApp({
      PAYMENT_PROVIDER: 'stripe',
      STRIPE_SECRET_KEY: 'sk_test_dummy',
      STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  function event(type: string, sessionId: string, amount = 4500): string {
    return JSON.stringify({
      id: `evt_${randomUUID()}`,
      object: 'event',
      type,
      data: {
        object: {
          id: sessionId,
          object: 'checkout.session',
          payment_status: 'paid',
          amount_total: amount,
          currency: 'usd',
        },
      },
    });
  }

  it('solo acepta eventos firmados; el pago se aplica una vez aunque el evento se repita', async () => {
    const dentist = cookieHeader(cookiesFrom(await http().post('/v1/auth/demo').expect(200)), 'dc_access');
    const { patientId, patient } = await patientWithPlan(app, dentist);
    const plan = treatmentPlanSchema.parse(
      (
        await http()
          .post(`/v1/patients/${patientId}/plan/stages`)
          .set('Cookie', dentist)
          .send({ name: 'Urgente', keys: [CARIES_16] })
          .expect(201)
      ).body,
    );
    const stageId = plan.stages[0]!.id;
    await http()
      .post(`/v1/public/plan-stages/${stageId}/consent`)
      .set('Cookie', patient)
      // Un nombre fuera de Latin-1 firma igual (antes rompía el PDF).
      .send({ signerName: 'Nguyễn Thị Ánh', signature: SIGNATURE, accept: true, locale: 'es' })
      .expect(200);

    // Un intento de pago abierto, como lo dejaría Stripe Checkout.
    const sessionId = `cs_test_${randomUUID().replace(/-/g, '')}`;
    const owner = new pg.Client({ connectionString: testUrls().owner });
    await owner.connect();
    try {
      await owner.query(
        `INSERT INTO payment (id, clinic_id, patient_id, stage_id, provider, provider_ref, amount_cents, idempotency_key)
         SELECT gen_random_uuid(), clinic_id, patient_id, id, 'stripe', $2, 4500, gen_random_uuid()::text FROM plan_stage WHERE id = $1`,
        [stageId, sessionId],
      );
    } finally {
      await owner.end();
    }

    const payload = event('checkout.session.completed', sessionId);
    const signed = stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    const forged = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_otro' });
    const send = (signature: string | null, body = payload) => {
      const call = http().post('/v1/webhooks/stripe').set('Content-Type', 'application/json');
      return (signature ? call.set('Stripe-Signature', signature) : call).send(body);
    };

    await send(null).expect(400);
    await send(forged).expect(400);
    // Cuerpo cambiado con la firma del original.
    await send(signed, payload.replace('paid', 'unpaid')).expect(400);

    // Firmado pero con otro monto: se acepta el aviso y la etapa no se paga.
    const short = event('checkout.session.completed', sessionId, 100);
    await send(stripe.webhooks.generateTestHeaderString({ payload: short, secret: WEBHOOK_SECRET }), short).expect(200);
    const unpaid = treatmentPlanSchema.parse(
      (await http().get(`/v1/patients/${patientId}/plan`).set('Cookie', dentist)).body,
    );
    expect(unpaid.stages[0]!.status).toBe('accepted');

    await send(signed).expect(200);
    await send(signed).expect(200);
    const after = treatmentPlanSchema.parse(
      (await http().get(`/v1/patients/${patientId}/plan`).set('Cookie', dentist)).body,
    );
    expect(after.stages[0]!.status).toBe('paid');

    // Un evento de un pago que no existe se acepta sin efecto.
    const unknown = event('checkout.session.completed', 'cs_test_desconocido');
    await send(stripe.webhooks.generateTestHeaderString({ payload: unknown, secret: WEBHOOK_SECRET }), unknown).expect(
      200,
    );
  });
});
