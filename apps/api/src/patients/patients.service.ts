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
      const where = { clinicId: session.clinicId };
      const [rows, visits, pending, stages] = await Promise.all([
        tx.patient.findMany({ where, select: SUMMARY, orderBy: { fullName: 'asc' } }),
        tx.visit.groupBy({ by: ['patientId'], where, _max: { visitedOn: true } }),
        // Pendiente con tratamiento: diagnóstico o plan, sin contar "ausente".
        tx.findingState.groupBy({
          by: ['patientId'],
          where: { ...where, status: { in: ['diagnosis', 'planned'] }, condition: { not: 'missing' } },
          _count: { _all: true },
        }),
        tx.planStage.findMany({
          where: { ...where, status: { in: ['proposed', 'accepted'] } },
          select: { patientId: true, status: true },
        }),
      ]);
      const lastVisit = new Map(visits.map((row) => [row.patientId, row._max.visitedOn]));
      const pendingCount = new Map(pending.map((row) => [row.patientId, row._count._all]));
      const state = new Map<string, 'to_sign' | 'to_pay'>();
      for (const stage of stages) {
        // Firmar va antes que pagar: es lo que la dentista tiene que mover.
        if (stage.status === 'proposed') state.set(stage.patientId, 'to_sign');
        else if (!state.has(stage.patientId)) state.set(stage.patientId, 'to_pay');
      }
      return {
        items: rows.map((row) => ({
          ...toSummary(row),
          lastVisitOn: lastVisit.get(row.id)?.toISOString().slice(0, 10) ?? null,
          pendingCount: pendingCount.get(row.id) ?? 0,
          planState: state.get(row.id) ?? 'none',
        })),
      };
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
