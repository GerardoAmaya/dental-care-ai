import { Injectable } from '@nestjs/common';
import type { CreatePatient, PatientList, PatientSummary } from '@dental/shared';
import { ClinicDb } from '../common/clinic-db.service.js';
import type { SessionContext } from '../common/session.js';

const SUMMARY = { id: true, fullName: true, birthDate: true } as const;

function toSummary(row: { id: string; fullName: string; birthDate: Date }): PatientSummary {
  return { id: row.id, fullName: row.fullName, birthDate: row.birthDate.toISOString().slice(0, 10) };
}

// Cada consulta filtra por clínica dos veces: con el where explícito (la
// validación en la API) y con RLS en la base (docs/adr/0003). Si una de las
// dos se olvida, la otra sigue protegiendo.
@Injectable()
export class PatientsService {
  constructor(private readonly clinicDb: ClinicDb) {}

  list(session: SessionContext): Promise<PatientList> {
    return this.clinicDb.run(session, async (tx) => {
      const rows = await tx.patient.findMany({
        where: { clinicId: session.clinicId },
        select: SUMMARY,
        orderBy: { fullName: 'asc' },
      });
      return { items: rows.map(toSummary) };
    });
  }

  // Abrir un expediente deja registro en la auditoría (OWASP A09).
  get(session: SessionContext, id: string): Promise<PatientSummary | null> {
    return this.clinicDb.run(session, async (tx) => {
      const row = await tx.patient.findFirst({ where: { id, clinicId: session.clinicId }, select: SUMMARY });
      if (!row) return null;
      await tx.auditLog.create({
        data: {
          clinicId: session.clinicId,
          actorId: session.userId,
          action: 'patient.read',
          entityType: 'patient',
          entityId: id,
        },
      });
      return toSummary(row);
    });
  }

  create(session: SessionContext, input: CreatePatient): Promise<PatientSummary> {
    return this.clinicDb.run(session, async (tx) => {
      const row = await tx.patient.create({
        data: {
          clinicId: session.clinicId,
          fullName: input.fullName,
          birthDate: new Date(`${input.birthDate}T00:00:00Z`),
        },
        select: SUMMARY,
      });
      await tx.auditLog.create({
        data: {
          clinicId: session.clinicId,
          actorId: session.userId,
          action: 'patient.create',
          entityType: 'patient',
          entityId: row.id,
        },
      });
      return toSummary(row);
    });
  }
}
