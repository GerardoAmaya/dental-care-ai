import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  chartSchema,
  clinicalNoteListSchema,
  clinicalNoteSchema,
  dictationCapabilitiesSchema,
  dictationEventSchema,
  noteEventSchema,
  patientListSchema,
  visitSchema,
  type DictationEvent,
} from '@dental/shared';
import pg from 'pg';
import request from 'supertest';
import { cookieHeader, cookiesFrom, createTestApp, login } from './support/app.js';
import { testUrls } from './support/test-database.js';

// Lee el cuerpo completo como texto, sea cual sea el Content-Type.
function asText(response: request.Response, done: (error: Error | null, body: string) => void) {
  const stream = response as unknown as NodeJS.ReadableStream;
  let text = '';
  stream.on('data', (chunk: Buffer) => (text += chunk.toString('utf8')));
  stream.on('end', () => done(null, text));
}

function lines(body: unknown): unknown[] {
  return String(body)
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

// Dictado con IA (fase 3) con el intérprete de pruebas (AI_PROVIDER=fake):
// recorre el flujo completo sin red ni costo. El modelo real se mide aparte
// (scripts/eval-dictation.ts).
describe('dictado con IA', () => {
  let app: INestApplication;
  let dentistA: string;
  let assistantA: string;
  let dentistB: string;
  let patientId: string;
  let visitId: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp({ AI_PROVIDER: 'fake' });
    dentistA = cookieHeader(cookiesFrom(await http().post('/v1/auth/demo').expect(200)), 'dc_access');
    assistantA = cookieHeader(await login(app, 'asistente@losvolcanes.test'), 'dc_access');
    dentistB = cookieHeader(await login(app, 'dentista@lagoazul.test'), 'dc_access');
    patientId = (
      await http()
        .post('/v1/patients')
        .set('Cookie', assistantA)
        .send({ fullName: 'Paciente del Dictado', birthDate: '1985-03-03' })
        .expect(201)
    ).body.id;
    visitId = visitSchema.parse(
      (await http().post(`/v1/patients/${patientId}/visits`).set('Cookie', dentistA).expect(201)).body,
    ).id;
  });

  afterAll(async () => {
    await app.close();
  });

  const interpret = (cookie: string, transcript: string) =>
    http()
      .post(`/v1/patients/${patientId}/dictation`)
      .set('Cookie', cookie)
      .send({ transcript })
      .buffer(true)
      .parse(asText);

  it('dice qué puede hacer: interpretar sí, voz a texto no (sin Speech-to-Text en pruebas)', async () => {
    const body = dictationCapabilitiesSchema.parse(
      (await http().get('/v1/dictation/capabilities').set('Cookie', assistantA).expect(200)).body,
    );
    expect(body).toEqual({ interpret: true, speech: false });
  });

  it('propone en vivo y no guarda nada: la IA propone, el doctor confirma', async () => {
    const response = await interpret(dentistA, 'Caries oclusal y distal en la 16. Hola.').expect(200);
    expect(response.headers['content-type']).toContain('application/x-ndjson');
    expect(response.headers['cache-control']).toBe('no-store');
    const events = lines(response.body).map((event) => dictationEventSchema.parse(event));
    expect(events.filter((event) => event.type === 'proposal')).toHaveLength(2);
    const done = events.at(-1) as Extract<DictationEvent, { type: 'done' }>;
    expect(done.type).toBe('done');
    expect(done.proposals.map((p) => p.kind)).toEqual(['new', 'new']);
    expect(done.unrecognized).toEqual(['Hola']);

    const chart = chartSchema.parse(
      (await http().get(`/v1/patients/${patientId}/chart`).set('Cookie', dentistA).expect(200)).body,
    );
    expect(chart.findings).toEqual([]);
  });

  it('lo confirmado entra como un lote normal, marcado como dictado', async () => {
    const response = await http()
      .post(`/v1/patients/${patientId}/findings`)
      .set('Cookie', dentistA)
      .send({
        visitId,
        batchId: randomUUID(),
        source: 'dictation',
        ops: [
          {
            op: 'record',
            finding: { scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries', status: 'diagnosis' },
          },
        ],
      })
      .expect(201);
    const chart = chartSchema.parse(response.body);
    expect(chart.events[0]!.source).toBe('dictation');

    // Lo que ya está igual ya no se propone; lo que cambia de estado, sí.
    const again = lines(
      (await interpret(dentistA, 'Caries oclusal en la 16. Se realizó la resina oclusal de la 16.').expect(200)).body,
    ).map((event) => dictationEventSchema.parse(event));
    const done = again.at(-1) as Extract<DictationEvent, { type: 'done' }>;
    expect(done.proposals.map((p) => `${p.finding.condition}:${p.kind}`)).toEqual(['resin:new']);
  });

  it('valida el dictado: vacío o demasiado largo es 400', async () => {
    await http()
      .post(`/v1/patients/${patientId}/dictation`)
      .set('Cookie', dentistA)
      .send({ transcript: ' ' })
      .expect(400);
    await http()
      .post(`/v1/patients/${patientId}/dictation`)
      .set('Cookie', dentistA)
      .send({ transcript: 'a'.repeat(2001) })
      .expect(400);
  });

  it('otra clínica no puede dictar ni leer notas de este paciente (BOLA)', async () => {
    await interpret(dentistB, 'Caries oclusal en la 16.').expect(404);
    await http().get(`/v1/patients/${patientId}/notes`).set('Cookie', dentistB).expect(404);
    await http()
      .post(`/v1/patients/${patientId}/notes`)
      .set('Cookie', dentistB)
      .send({ visitId, body: 'x', fromDraft: false })
      .expect(404);
  });

  it('sin sesión, 401', async () => {
    await http().post(`/v1/patients/${patientId}/dictation`).send({ transcript: 'Caries en la 16' }).expect(401);
  });

  describe('nota clínica', () => {
    it('el borrador llega por partes y no se guarda solo', async () => {
      const response = await http()
        .post(`/v1/patients/${patientId}/notes/draft?locale=es`)
        .set('Cookie', dentistA)
        .send({ visitId })
        .buffer(true)
        .parse(asText)
        .expect(200);
      const events = lines(response.body).map((event) => noteEventSchema.parse(event));
      const text = events.map((event) => (event.type === 'text' ? event.text : '')).join('');
      expect(text).toContain('Nota de prueba');
      expect(events.at(-1)).toEqual({ type: 'done' });
      const list = clinicalNoteListSchema.parse(
        (await http().get(`/v1/patients/${patientId}/notes`).set('Cookie', dentistA).expect(200)).body,
      );
      expect(list.items).toEqual([]);
    });

    it('la asistente no redacta ni firma notas', async () => {
      await http()
        .post(`/v1/patients/${patientId}/notes/draft`)
        .set('Cookie', assistantA)
        .send({ visitId })
        .expect(403);
      await http()
        .post(`/v1/patients/${patientId}/notes`)
        .set('Cookie', assistantA)
        .send({ visitId, body: 'x', fromDraft: false })
        .expect(403);
    });

    it('una consulta de otro paciente es 404', async () => {
      const patients = patientListSchema.parse((await http().get('/v1/patients').set('Cookie', dentistA)).body);
      const other = patients.items.find((patient) => patient.id !== patientId)!.id;
      await http().post(`/v1/patients/${other}/notes/draft`).set('Cookie', dentistA).send({ visitId }).expect(404);
      await http()
        .post(`/v1/patients/${other}/notes`)
        .set('Cookie', dentistA)
        .send({ visitId, body: 'x', fromDraft: false })
        .expect(404);
    });

    it('guardar crea versiones; la lista muestra la vigente de cada consulta', async () => {
      const first = clinicalNoteSchema.parse(
        (
          await http()
            .post(`/v1/patients/${patientId}/notes`)
            .set('Cookie', dentistA)
            .send({ visitId, body: 'Primera versión.', fromDraft: true })
            .expect(201)
        ).body,
      );
      expect(first.authorName).toBe('Dra. Ana Lucía Ramírez');
      await http()
        .post(`/v1/patients/${patientId}/notes`)
        .set('Cookie', dentistA)
        .send({ visitId, body: 'Segunda versión, corregida.', fromDraft: true })
        .expect(201);
      const list = clinicalNoteListSchema.parse(
        (await http().get(`/v1/patients/${patientId}/notes`).set('Cookie', assistantA).expect(200)).body,
      );
      expect(list.items.map((note) => note.body)).toEqual(['Segunda versión, corregida.']);
    });

    it('la nota es de solo alta: ni la API ni el dueño de las tablas la cambian', async () => {
      const app = new pg.Client({ connectionString: testUrls().app });
      const owner = new pg.Client({ connectionString: testUrls().owner });
      await app.connect();
      await owner.connect();
      try {
        await expect(app.query('DELETE FROM clinical_note')).rejects.toThrow(/permission denied/);
        await expect(owner.query("UPDATE clinical_note SET body = 'x'")).rejects.toThrow(/solo alta/);
      } finally {
        await app.end();
        await owner.end();
      }
    });
  });

  describe('voz a texto', () => {
    it('sin Speech-to-Text configurado responde 503, y solo acepta audio WebM u Ogg', async () => {
      await http()
        .post('/v1/dictation/transcribe')
        .set('Cookie', dentistA)
        .set('Content-Type', 'audio/webm')
        .send(Buffer.from('fake audio'))
        .expect(503);
      await http()
        .post('/v1/dictation/transcribe')
        .set('Cookie', dentistA)
        .set('Content-Type', 'audio/mpeg')
        .send(Buffer.from('fake audio'))
        .expect(400);
    });

    it('más de 1 MB de audio es 413', async () => {
      await http()
        .post('/v1/dictation/transcribe')
        .set('Cookie', dentistA)
        .set('Content-Type', 'audio/webm')
        .send(Buffer.alloc(1_000_001))
        .expect(413);
    });
  });
});

describe('dictado sin IA configurada', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('lo dice en capacidades y responde 503 sin llamar a nadie', async () => {
    const cookie = cookieHeader(
      cookiesFrom(await request(app.getHttpServer()).post('/v1/auth/demo').expect(200)),
      'dc_access',
    );
    const caps = await request(app.getHttpServer()).get('/v1/dictation/capabilities').set('Cookie', cookie).expect(200);
    expect(caps.body).toEqual({ interpret: false, speech: false });
    const list = patientListSchema.parse(
      (await request(app.getHttpServer()).get('/v1/patients').set('Cookie', cookie)).body,
    );
    await request(app.getHttpServer())
      .post(`/v1/patients/${list.items[0]!.id}/dictation`)
      .set('Cookie', cookie)
      .send({ transcript: 'Caries oclusal en la 16' })
      .expect(503);
  });
});
