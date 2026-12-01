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
  // Casos ya cerrados en meses pasados (consulta, tratamiento hecho, etapa
  // firmada y pagada): le dan al panel meses de actividad que mostrar.
  activity?: { daysAgo: number; patient: string; stage: string; items: Omit<SeedFinding, 'status'>[] }[];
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
    activity: [
      {
        daysAgo: 330,
        patient: 'Manuel Aguilar Castro',
        stage: 'Endodoncia',
        items: [{ tooth: 46, condition: 'root_canal' }],
      },
      {
        daysAgo: 300,
        patient: 'Valeria Guzmán',
        stage: 'Sellantes',
        items: [
          { tooth: 26, surface: 'occlusal', condition: 'sealant' },
          { tooth: 36, surface: 'occlusal', condition: 'sealant' },
        ],
      },
      {
        daysAgo: 268,
        patient: 'Daniela Rivas Orellana',
        stage: 'Resinas',
        items: [
          { tooth: 25, surface: 'mesial', condition: 'resin' },
          { tooth: 14, surface: 'distal', condition: 'resin' },
        ],
      },
      {
        daysAgo: 238,
        patient: 'Ricardo Flores Menjívar',
        stage: 'Extracción',
        items: [{ tooth: 48, condition: 'extraction' }],
      },
      { daysAgo: 212, patient: 'Manuel Aguilar Castro', stage: 'Corona', items: [{ tooth: 46, condition: 'crown' }] },
      { daysAgo: 181, patient: 'Daniela Rivas Orellana', stage: 'Corona', items: [{ tooth: 11, condition: 'crown' }] },
      {
        daysAgo: 152,
        patient: 'Valeria Guzmán',
        stage: 'Sellantes',
        items: [
          { tooth: 46, surface: 'occlusal', condition: 'sealant' },
          { tooth: 16, surface: 'occlusal', condition: 'sealant' },
        ],
      },
      {
        daysAgo: 121,
        patient: 'Ricardo Flores Menjívar',
        stage: 'Resinas',
        items: [
          { tooth: 27, surface: 'occlusal', condition: 'resin' },
          { tooth: 17, surface: 'occlusal', condition: 'resin' },
        ],
      },
      {
        daysAgo: 94,
        patient: 'Manuel Aguilar Castro',
        stage: 'Implante',
        items: [{ tooth: 35, condition: 'implant' }],
      },
      {
        daysAgo: 68,
        patient: 'Daniela Rivas Orellana',
        stage: 'Endodoncia y corona',
        items: [
          { tooth: 21, condition: 'root_canal' },
          { tooth: 21, condition: 'crown' },
        ],
      },
      { daysAgo: 40, patient: 'Ricardo Flores Menjívar', stage: 'Corona', items: [{ tooth: 26, condition: 'crown' }] },
      {
        daysAgo: 25,
        patient: 'Valeria Guzmán',
        stage: 'Resina',
        items: [{ tooth: 46, surface: 'buccal', condition: 'resin' }],
      },
      {
        daysAgo: 12,
        patient: 'Manuel Aguilar Castro',
        stage: 'Extracción y resina',
        items: [
          { tooth: 18, condition: 'extraction' },
          { tooth: 45, surface: 'distal', condition: 'resin' },
        ],
      },
      {
        daysAgo: 6,
        patient: 'Daniela Rivas Orellana',
        stage: 'Resina',
        items: [{ tooth: 24, surface: 'occlusal', condition: 'resin' }],
      },
      {
        daysAgo: 3,
        patient: 'Ricardo Flores Menjívar',
        stage: 'Implante',
        items: [{ tooth: 37, condition: 'implant' }],
      },
      // Un caso cerrado hoy: así el mes en curso no sale vacío en sus primeros días.
      {
        daysAgo: 0,
        patient: 'Manuel Aguilar Castro',
        stage: 'Endodoncia y corona',
        items: [
          { tooth: 36, condition: 'root_canal' },
          { tooth: 36, condition: 'crown' },
        ],
      },
    ],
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
    // Firmada hace 50 días; la pagada, al día siguiente.
    await signStage(tx, clinic, patient, created.id, stage.name, items, signedAt);
    if (stage.status === 'paid') await payStage(tx, clinic, patient, created.id, items, addDays(signedAt, 1));
  }
}

type StageItem = Omit<SeedFinding, 'status'> & { treatment: string; priceCents: number };

const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 24 * 3600_000);
const totalOf = (items: StageItem[]) => items.reduce((sum, item) => sum + item.priceCents, 0);

// Consentimiento sellado con el certificado de desarrollo; la etapa queda aceptada.
async function signStage(
  tx: SeedTx,
  clinic: SeedClinic,
  patient: { id: string; fullName: string },
  stageId: string,
  stageName: string,
  items: StageItem[],
  signedAt: Date,
): Promise<void> {
  const { pdf, sha256 } = await buildSignedConsent(
    {
      locale: 'es',
      clinicName: clinic.name,
      patientName: patient.fullName,
      stageName,
      items: items.map((item) => ({
        key: item.surface
          ? { scope: 'surface', tooth: item.tooth, surface: item.surface, condition: item.condition as 'caries' }
          : { scope: 'tooth', tooth: item.tooth, condition: item.condition as 'crown' },
        treatment: item.treatment as 'resin',
        priceCents: item.priceCents,
      })),
      totalCents: totalOf(items),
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
      stageId,
      signerName: patient.fullName,
      signedAt,
      pdf: new Uint8Array(pdf),
      pdfSha256: sha256,
    },
  });
  await tx.planStage.update({ where: { id: stageId }, data: { status: 'accepted', updatedAt: signedAt } });
}

// Pago de ejemplo confirmado; la etapa queda pagada.
async function payStage(
  tx: SeedTx,
  clinic: SeedClinic,
  patient: { id: string },
  stageId: string,
  items: StageItem[],
  paidAt: Date,
): Promise<void> {
  await tx.payment.create({
    data: {
      clinicId: clinic.id,
      patientId: patient.id,
      stageId,
      provider: 'fake',
      providerRef: `seed_${stageId}`,
      amountCents: totalOf(items),
      status: 'succeeded',
      idempotencyKey: randomUUID(),
      createdAt: paidAt,
      updatedAt: paidAt,
    },
  });
  await tx.planStage.update({ where: { id: stageId }, data: { status: 'paid', updatedAt: paidAt } });
}

// Casos cerrados: una consulta con el tratamiento hecho, la etapa firmada ese
// día y pagada dos días después (o hoy, si cae en el futuro).
async function seedActivity(tx: SeedTx, clinic: SeedClinic): Promise<void> {
  const today = Date.parse(`${civilDate()}T00:00:00Z`);
  const dentist = await tx.user.findFirstOrThrow({ where: { clinicId: clinic.id, role: 'dentist' } });
  for (const entry of clinic.activity!) {
    const patient = await tx.patient.findFirstOrThrow({ where: { clinicId: clinic.id, fullName: entry.patient } });
    const day = new Date(today - entry.daysAgo * 24 * 3600_000);
    // Nunca en el futuro: el caso de hoy queda una hora antes de sembrar.
    const at = new Date(Math.min(addDays(day, 0.6).getTime(), Date.now() - 3600_000));
    const visit = await tx.visit.create({
      data: { clinicId: clinic.id, patientId: patient.id, dentistId: dentist.id, visitedOn: day, createdAt: at },
    });
    const batchId = randomUUID();
    await tx.findingEvent.createMany({
      data: entry.items.map((item, seq) => ({
        clinicId: clinic.id,
        patientId: patient.id,
        visitId: visit.id,
        authorId: dentist.id,
        batchId,
        seq,
        op: 'record' as const,
        tooth: item.tooth,
        surface: item.surface ?? '',
        condition: item.condition,
        status: 'done',
        at: new Date(at.getTime() + seq * 60_000),
      })),
    });
    const stage = await tx.planStage.create({
      data: {
        clinicId: clinic.id,
        patientId: patient.id,
        name: entry.stage,
        position: 0,
        createdById: dentist.id,
        createdAt: at,
      },
    });
    const items = entry.items.map((item) => ({
      ...item,
      treatment: TREATMENT[item.condition]!,
      priceCents: clinic.prices[TREATMENT[item.condition]!]!,
    }));
    await tx.planItem.createMany({
      data: items.map((item) => ({
        clinicId: clinic.id,
        patientId: patient.id,
        stageId: stage.id,
        tooth: item.tooth,
        surface: item.surface ?? '',
        condition: item.condition,
        treatment: item.treatment,
        priceCents: item.priceCents,
      })),
    });
    await signStage(tx, clinic, patient, stage.id, entry.stage, items, at);
    const paidAt = addDays(at, 2).getTime() > Date.now() ? new Date() : addDays(at, 2);
    await payStage(tx, clinic, patient, stage.id, items, paidAt);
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
      await prisma.$transaction(
        async (tx) => {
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
          if (clinic.activity) await seedActivity(tx, clinic);
        },
        // Contra Neon cada consulta cruza la red y los consentimientos se firman:
        // el límite de 5 s de Prisma no alcanza para una clínica completa.
        { timeout: 120_000, maxWait: 10_000 },
      );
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
