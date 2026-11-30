// Datos semilla: dos clínicas ficticias con usuarios de los tres roles y
// pacientes inventados. Corre como el dueño de la base. El dueño tiene
// BYPASSRLS (igual que en Neon), pero cada clínica se siembra igual en su
// propia transacción con app.clinic_id fijado, como hace la API: así la semilla
// sigue funcionando si algún día el dueño pierde ese atributo.
//
// Uso: pnpm --filter @dental/api db:seed (borra y vuelve a sembrar).
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { hash } from '@node-rs/argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { civilDate } from '@dental/shared';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { buildSignedConsent, developmentCertificate } from '../src/plan/consent-pdf.js';

type Role = 'owner' | 'dentist' | 'assistant';

interface SeedFinding {
  tooth: number;
  surface?: 'occlusal' | 'mesial' | 'distal' | 'buccal' | 'lingual';
  condition: string;
  status: 'diagnosis' | 'planned' | 'done' | 'existing';
}

interface SeedClinic {
  id: string;
  name: string;
  slug: string;
  users: { email: string; name: string; role: Role; demo?: boolean }[];
  patients: [string, string][];
  // Precios en centavos (docs/adr/0013).
  prices: Record<string, number>;
  // Una consulta de ejemplo: paciente, quien la atiende y lo que encontró.
  visit?: { patient: string; dentist: string; findings: SeedFinding[] };
  // Historia de un paciente (fase 5): consultas pasadas y etapas del plan, para
  // que la línea de tiempo y el panel tengan qué mostrar.
  history?: {
    patient: string;
    dentist: string;
    visits: { daysAgo: number; ops: (SeedFinding | { remove: Omit<SeedFinding, 'status'> })[] }[];
    stages: { name: string; status: 'proposed' | 'accepted' | 'paid'; items: Omit<SeedFinding, 'status'>[] }[];
  };
}

// Ids fijos: los tests y la demo pueden referirse a ellos.
export const SEED_CLINICS: SeedClinic[] = [
  {
    id: '0b6f7f1e-6a59-4c9a-9a51-3d1f0c2a7a01',
    name: 'Clínica Dental Los Volcanes',
    slug: 'los-volcanes',
    users: [
      { email: 'duena@losvolcanes.test', name: 'Marta Quintanilla', role: 'owner' },
      { email: 'demo@dentalcare.test', name: 'Dra. Ana Lucía Ramírez', role: 'dentist', demo: true },
      { email: 'asistente@losvolcanes.test', name: 'Carlos Mejía', role: 'assistant' },
    ],
    patients: [
      ['Sofía Hernández Alvarado', '1991-04-12'],
      ['José Antonio Martínez', '1978-09-30'],
      ['Gabriela Portillo', '2003-01-22'],
      ['Luis Fernando Cruz', '1965-11-05'],
      ['Daniela Rivas Orellana', '1987-06-17'],
      ['Ricardo Flores Menjívar', '1999-02-08'],
      ['Valeria Guzmán', '2010-08-14'],
      ['Manuel Aguilar Castro', '1972-03-27'],
    ],
    prices: { resin: 4500, sealant: 2500, root_canal: 18000, crown: 32000, extraction: 4000, implant: 95000 },
    visit: {
      patient: 'Sofía Hernández Alvarado',
      dentist: 'demo@dentalcare.test',
      findings: [
        { tooth: 16, surface: 'occlusal', condition: 'caries', status: 'diagnosis' },
        { tooth: 24, surface: 'mesial', condition: 'caries', status: 'diagnosis' },
        { tooth: 21, surface: 'mesial', condition: 'resin', status: 'existing' },
        { tooth: 36, condition: 'root_canal', status: 'planned' },
        { tooth: 36, condition: 'crown', status: 'planned' },
        { tooth: 46, condition: 'missing', status: 'existing' },
        { tooth: 46, condition: 'implant', status: 'planned' },
      ],
    },
    history: {
      patient: 'José Antonio Martínez',
      dentist: 'demo@dentalcare.test',
      visits: [
        {
          daysAgo: 120,
          ops: [
            { tooth: 46, surface: 'occlusal', condition: 'caries', status: 'diagnosis' },
            { tooth: 26, surface: 'distal', condition: 'caries', status: 'diagnosis' },
            { tooth: 11, condition: 'crown', status: 'existing' },
            { tooth: 37, condition: 'missing', status: 'existing' },
            { tooth: 36, condition: 'root_canal', status: 'planned' },
          ],
        },
        {
          daysAgo: 60,
          ops: [
            { remove: { tooth: 46, surface: 'occlusal', condition: 'caries' } },
            { tooth: 46, surface: 'occlusal', condition: 'resin', status: 'done' },
            { tooth: 36, condition: 'root_canal', status: 'done' },
            { tooth: 36, condition: 'crown', status: 'planned' },
          ],
        },
        { daysAgo: 35, ops: [{ tooth: 37, condition: 'implant', status: 'planned' }] },
      ],
      stages: [
        {
          name: 'Urgente',
          status: 'paid',
          items: [
            { tooth: 36, condition: 'root_canal' },
            { tooth: 26, surface: 'distal', condition: 'caries' },
          ],
        },
        { name: 'Restauración', status: 'accepted', items: [{ tooth: 36, condition: 'crown' }] },
        { name: 'Implante', status: 'proposed', items: [{ tooth: 37, condition: 'implant' }] },
      ],
    },
  },
  {
    id: '7c2d4b8a-1f3e-4e6b-8d2a-5b9c0e1f2a02',
    name: 'Clínica Dental Lago Azul',
    slug: 'lago-azul',
    users: [
      { email: 'dueno@lagoazul.test', name: 'Roberto Escobar', role: 'owner' },
      { email: 'dentista@lagoazul.test', name: 'Dr. Ernesto Villalta', role: 'dentist' },
    ],
    patients: [
      ['Patricia Lemus', '1983-12-01'],
      ['Andrés Sandoval', '1995-07-19'],
      ['Claudia Navarrete', '1969-05-03'],
      ['Fernando Ayala', '2001-10-25'],
    ],
    prices: { resin: 5000, sealant: 3000, root_canal: 20000, crown: 35000, extraction: 4500, implant: 110000 },
  },
];

const TREATMENT: Record<string, string> = {
  caries: 'resin',
  resin: 'resin',
  sealant: 'sealant',
  root_canal: 'root_canal',
  crown: 'crown',
  extraction: 'extraction',
  implant: 'implant',
};

// PNG de 1x1 como trazo de la firma de ejemplo.
const SAMPLE_SIGNATURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

type SeedTx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

async function seedHistory(tx: SeedTx, clinic: SeedClinic): Promise<void> {
  const history = clinic.history!;
  const patient = await tx.patient.findFirstOrThrow({ where: { clinicId: clinic.id, fullName: history.patient } });
  const dentist = await tx.user.findUniqueOrThrow({ where: { email: history.dentist } });
  const today = Date.parse(`${civilDate()}T00:00:00Z`);
  for (const entry of history.visits) {
    const day = new Date(today - entry.daysAgo * 24 * 3600_000);
    const visit = await tx.visit.create({
      data: { clinicId: clinic.id, patientId: patient.id, dentistId: dentist.id, visitedOn: day, createdAt: day },
    });
    const batchId = randomUUID();
    await tx.findingEvent.createMany({
      data: entry.ops.map((op, seq) => {
        const target = 'remove' in op ? op.remove : op;
        return {
          clinicId: clinic.id,
          patientId: patient.id,
          visitId: visit.id,
          authorId: dentist.id,
          batchId,
          seq,
          op: 'remove' in op ? ('remove' as const) : ('record' as const),
          tooth: target.tooth,
          surface: target.surface ?? '',
          condition: target.condition,
          status: 'remove' in op ? null : op.status,
          at: new Date(day.getTime() + 15 * 3600_000 + seq * 60_000),
        };
      }),
    });
  }
  // Etapas con el precio de la lista; las firmadas llevan su consentimiento
  // sellado con el certificado de desarrollo y la pagada, su pago de ejemplo.
  const signedAt = new Date(today - 50 * 24 * 3600_000);
  for (const [position, stage] of history.stages.entries()) {
    const created = await tx.planStage.create({
      data: { clinicId: clinic.id, patientId: patient.id, name: stage.name, position, createdById: dentist.id },
    });
    const items = stage.items.map((item) => ({
      ...item,
      treatment: TREATMENT[item.condition]!,
      priceCents: clinic.prices[TREATMENT[item.condition]!]!,
    }));
    await tx.planItem.createMany({
      data: items.map((item) => ({
        clinicId: clinic.id,
        patientId: patient.id,
        stageId: created.id,
        tooth: item.tooth,
        surface: item.surface ?? '',
        condition: item.condition,
        treatment: item.treatment,
        priceCents: item.priceCents,
      })),
    });
    if (stage.status === 'proposed') continue;
    const totalCents = items.reduce((sum, item) => sum + item.priceCents, 0);
    const { pdf, sha256 } = await buildSignedConsent(
      {
        locale: 'es',
        clinicName: clinic.name,
        patientName: patient.fullName,
        stageName: stage.name,
        items: items.map((item) => ({
          key: item.surface
            ? { scope: 'surface', tooth: item.tooth, surface: item.surface, condition: item.condition as 'caries' }
            : { scope: 'tooth', tooth: item.tooth, condition: item.condition as 'crown' },
          treatment: item.treatment as 'resin',
          priceCents: item.priceCents,
        })),
        totalCents,
        signerName: patient.fullName,
        signature: SAMPLE_SIGNATURE,
        signedAt,
        ip: null,
      },
      { p12: developmentCertificate(), password: '' },
    );
    await tx.consent.create({
      data: {
        clinicId: clinic.id,
        patientId: patient.id,
        stageId: created.id,
        signerName: patient.fullName,
        signedAt,
        pdf: new Uint8Array(pdf),
        pdfSha256: sha256,
      },
    });
    await tx.planStage.update({ where: { id: created.id }, data: { status: 'accepted' } });
    if (stage.status === 'paid') {
      await tx.payment.create({
        data: {
          clinicId: clinic.id,
          patientId: patient.id,
          stageId: created.id,
          provider: 'fake',
          providerRef: `seed_${created.id}`,
          amountCents: totalCents,
          status: 'succeeded',
          idempotencyKey: randomUUID(),
        },
      });
      await tx.planStage.update({ where: { id: created.id }, data: { status: 'paid' } });
    }
  }
}

export async function runSeed(ownerUrl: string, userPassword: string): Promise<void> {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl }) });
  try {
    // TRUNCATE no pasa por RLS y solo lo puede hacer el dueño. Tampoco dispara
    // el trigger que impide borrar eventos: solo la semilla local lo usa.
    await prisma.$executeRawUnsafe(
      'TRUNCATE payment, consent, plan_item, plan_stage, clinical_note, share_link, finding_state, finding_event, visit, price, audit_log, patient, refresh_token, "user", clinic RESTART IDENTITY CASCADE',
    );
    const passwordHash = await hash(userPassword);
    // La cuenta demo entra solo por el botón de demo: su contraseña es
    // aleatoria y nadie la conoce.
    const demoHash = await hash(randomBytes(32).toString('base64url'));

    for (const clinic of SEED_CLINICS) {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.clinic_id', ${clinic.id}, true)`;
        await tx.clinic.create({ data: { id: clinic.id, name: clinic.name, slug: clinic.slug } });
        for (const user of clinic.users) {
          await tx.user.create({
            data: {
              clinicId: clinic.id,
              email: user.email,
              name: user.name,
              role: user.role,
              passwordHash: user.demo ? demoHash : passwordHash,
            },
          });
        }
        await tx.patient.createMany({
          data: clinic.patients.map(([fullName, birthDate]) => ({
            clinicId: clinic.id,
            fullName,
            birthDate: new Date(`${birthDate}T00:00:00Z`),
          })),
        });
        await tx.price.createMany({
          data: Object.entries(clinic.prices).map(([treatment, priceCents]) => ({
            clinicId: clinic.id,
            treatment,
            priceCents,
          })),
        });
        if (clinic.visit) {
          const patient = await tx.patient.findFirstOrThrow({
            where: { clinicId: clinic.id, fullName: clinic.visit.patient },
          });
          const dentist = await tx.user.findUniqueOrThrow({ where: { email: clinic.visit.dentist } });
          const visit = await tx.visit.create({
            data: {
              clinicId: clinic.id,
              patientId: patient.id,
              dentistId: dentist.id,
              visitedOn: new Date(`${civilDate()}T00:00:00Z`),
            },
          });
          // Los hallazgos entran como eventos; el trigger arma la proyección.
          const batchId = randomUUID();
          await tx.findingEvent.createMany({
            data: clinic.visit.findings.map((finding, seq) => ({
              clinicId: clinic.id,
              patientId: patient.id,
              visitId: visit.id,
              authorId: dentist.id,
              batchId,
              seq,
              op: 'record' as const,
              tooth: finding.tooth,
              surface: finding.surface ?? '',
              condition: finding.condition,
              status: finding.status,
            })),
          });
        }
        if (clinic.history) await seedHistory(tx, clinic);
      });
    }
  } finally {
    await prisma.$disconnect();
  }
}

// Ejecución directa desde la línea de comandos.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rootEnv = path.resolve(import.meta.dirname, '../../../.env');
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
  if (process.env.NODE_ENV === 'production') {
    console.error('La semilla borra todos los datos: no corre con NODE_ENV=production.');
    process.exit(1);
  }
  const ownerUrl = process.env.DATABASE_OWNER_URL;
  if (!ownerUrl) {
    console.error('Falta DATABASE_OWNER_URL.');
    process.exit(1);
  }
  // La contraseña por defecto está en este repositorio: solo vale contra una
  // base local. Contra Neon hay que dar una propia (pentest 2026-11-29).
  const host = new URL(ownerUrl).hostname;
  const isLocal = host === '127.0.0.1' || host === 'localhost';
  const password = process.env.SEED_USER_PASSWORD ?? (isLocal ? 'dental-dev-password' : undefined);
  if (!password || (!isLocal && password.length < 16)) {
    console.error('Fuera de localhost, SEED_USER_PASSWORD es obligatoria y debe tener al menos 16 caracteres.');
    process.exit(1);
  }
  await runSeed(ownerUrl, password);
  const users = SEED_CLINICS.flatMap((clinic) => clinic.users).length;
  const patients = SEED_CLINICS.flatMap((clinic) => clinic.patients).length;
  console.log(`Semilla: ${SEED_CLINICS.length} clínicas, ${users} usuarios, ${patients} pacientes (todos ficticios).`);
}
