import type { INestApplication } from '@nestjs/common';
import { patientListSchema } from '@dental/shared';
import pg from 'pg';
import request from 'supertest';
import { SEED_CLINICS } from '../prisma/seed.js';
import { cookieHeader, cookiesFrom, createTestApp, login } from './support/app.js';
import { testUrls } from './support/test-database.js';

const [CLINIC_A, CLINIC_B] = SEED_CLINICS as [(typeof SEED_CLINICS)[0], (typeof SEED_CLINICS)[0]];

// BOLA entre clínicas (OWASP API1 y A01). Se prueba en las dos capas: la API
// y la base directamente con el rol de la API, sin pasar por el código.
describe('aislamiento entre clínicas', () => {
  let app: INestApplication;
  let cookieA: string;
  let cookieB: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    cookieA = cookieHeader(cookiesFrom(await http().post('/v1/auth/demo').expect(200)), 'dc_access');
    cookieB = cookieHeader(await login(app, 'dentista@lagoazul.test'), 'dc_access');
  });

  afterAll(async () => {
    await app.close();
  });

  it('sin sesión no hay pacientes', async () => {
    await http().get('/v1/patients').expect(401);
  });

  it('cada clínica ve solo sus pacientes', async () => {
    const listA = patientListSchema.parse((await http().get('/v1/patients').set('Cookie', cookieA).expect(200)).body);
    const listB = patientListSchema.parse((await http().get('/v1/patients').set('Cookie', cookieB).expect(200)).body);
    // Independiente del orden de los archivos: otros tests crean pacientes.
    const namesA = listA.items.map((p) => p.fullName);
    const namesB = listB.items.map((p) => p.fullName);
    for (const [name] of CLINIC_A.patients) expect(namesA).toContain(name);
    for (const [name] of CLINIC_B.patients) expect(namesB).toContain(name);
    for (const [name] of CLINIC_B.patients) expect(namesA).not.toContain(name);
    for (const [name] of CLINIC_A.patients) expect(namesB).not.toContain(name);
  });

  it('pedir por id un paciente de otra clínica responde 404, igual que uno inexistente', async () => {
    const listB = patientListSchema.parse((await http().get('/v1/patients').set('Cookie', cookieB).expect(200)).body);
    const foreignId = listB.items[0]!.id;
    await http().get(`/v1/patients/${foreignId}`).set('Cookie', cookieB).expect(200);
    const foreign = await http().get(`/v1/patients/${foreignId}`).set('Cookie', cookieA).expect(404);
    const missing = await http()
      .get('/v1/patients/00000000-0000-4000-8000-000000000000')
      .set('Cookie', cookieA)
      .expect(404);
    expect(foreign.body).toEqual(missing.body);
  });

  it('ids mal formados e intentos de inyección responden 404 sin detalles', async () => {
    for (const id of ["1' OR '1'='1", '1;DROP TABLE patient', '../clinic', 'abc']) {
      const response = await http()
        .get(`/v1/patients/${encodeURIComponent(id)}`)
        .set('Cookie', cookieA)
        .expect(404);
      expect(response.body).toEqual({ code: 'not_found' });
    }
  });

  it('abrir un expediente deja registro en la auditoría de su clínica', async () => {
    const listA = patientListSchema.parse((await http().get('/v1/patients').set('Cookie', cookieA).expect(200)).body);
    await http().get(`/v1/patients/${listA.items[0]!.id}`).set('Cookie', cookieA).expect(200);
    const db = new pg.Client({ connectionString: testUrls().app });
    await db.connect();
    try {
      await db.query('BEGIN');
      await db.query(`SELECT set_config('app.clinic_id', $1, true)`, [CLINIC_A.id]);
      const { rows } = await db.query(
        `SELECT action, entity_id FROM audit_log WHERE action = 'patient.read' ORDER BY id DESC LIMIT 1`,
      );
      expect(rows[0]).toEqual({ action: 'patient.read', entity_id: listA.items[0]!.id });
      await db.query('ROLLBACK');
    } finally {
      await db.end();
    }
  });

  describe('en la base, con el rol de la API (segunda barrera)', () => {
    let db: pg.Client;

    beforeAll(async () => {
      db = new pg.Client({ connectionString: testUrls().app });
      await db.connect();
    });

    afterAll(async () => {
      await db.end();
    });

    afterEach(async () => {
      await db.query('ROLLBACK').catch(() => undefined);
    });

    async function asClinic(clinicId: string): Promise<void> {
      await db.query('BEGIN');
      await db.query(`SELECT set_config('app.clinic_id', $1, true)`, [clinicId]);
    }

    it('sin clínica fijada no se ve ninguna fila: falla cerrado', async () => {
      const { rows } = await db.query('SELECT count(*)::int AS n FROM patient');
      expect(rows[0].n).toBe(0);
    });

    it('aunque el código olvide el filtro, solo se ven las filas de la clínica fijada', async () => {
      await asClinic(CLINIC_A.id);
      const { rows } = await db.query('SELECT DISTINCT clinic_id FROM patient');
      expect(rows).toEqual([{ clinic_id: CLINIC_A.id }]);
    });

    it('no se puede escribir en otra clínica', async () => {
      await asClinic(CLINIC_A.id);
      await expect(
        db.query(
          `INSERT INTO patient (id, clinic_id, full_name, birth_date) VALUES (gen_random_uuid(), $1, 'Intruso', '2000-01-01')`,
          [CLINIC_B.id],
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it('el contexto fijado en una transacción no sobrevive a ella', async () => {
      await asClinic(CLINIC_A.id);
      await db.query('COMMIT');
      const { rows } = await db.query('SELECT count(*)::int AS n FROM patient');
      expect(rows[0].n).toBe(0);
    });

    it('el rol de la API no puede leer contraseñas ni tokens, ni borrar expedientes', async () => {
      await expect(db.query('SELECT password_hash FROM "user"')).rejects.toThrow(/permission denied/);
      await expect(db.query('SELECT token_hash FROM refresh_token')).rejects.toThrow(/permission denied/);
      await asClinic(CLINIC_A.id);
      await expect(db.query('DELETE FROM patient')).rejects.toThrow(/permission denied/);
    });

    it('el rol de la API no salta RLS ni puede tomar otro rol (verificado igual en Neon)', async () => {
      const { rows } = await db.query(
        `SELECT r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb,
                (SELECT count(*)::int FROM pg_auth_members m WHERE m.member = r.oid) AS memberships
         FROM pg_roles r WHERE r.rolname = current_user`,
      );
      expect(rows[0]).toEqual({
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
        memberships: 0,
      });
      await expect(db.query('SET ROLE dental_owner')).rejects.toThrow(/permission denied/);
    });

    it('las tablas de clínica tienen RLS activo y forzado', async () => {
      const { rows } = await db.query(
        `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
         WHERE relname IN ('clinic', 'patient', 'audit_log') ORDER BY relname`,
      );
      expect(rows).toEqual(
        ['audit_log', 'clinic', 'patient'].map((relname) => ({
          relname,
          relrowsecurity: true,
          relforcerowsecurity: true,
        })),
      );
    });

    it('no puede modificar ni borrar la auditoría', async () => {
      await asClinic(CLINIC_A.id);
      await expect(db.query(`UPDATE audit_log SET action = 'x'`)).rejects.toThrow(/permission denied/);
      await db.query('ROLLBACK');
      await asClinic(CLINIC_A.id);
      await expect(db.query('DELETE FROM audit_log')).rejects.toThrow(/permission denied/);
    });
  });
});
