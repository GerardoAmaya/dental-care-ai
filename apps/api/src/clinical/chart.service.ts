import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  civilDate,
  findingOpSchema,
  findingSourceSchema,
  type Chart,
  type ChartEvent,
  type Finding,
  type FindingOp,
  type RecordFindings,
  type Visit,
} from '@dental/shared';
import { ClinicDb, type ClinicTx } from '../common/clinic-db.service.js';
import type { SessionContext } from '../common/session.js';

// Cuántos eventos devuelve el historial (los más recientes).
const HISTORY_LIMIT = 200;

interface EventRow {
  id: bigint;
  visitId: string;
  authorId: string;
  op: 'record' | 'remove';
  tooth: number;
  surface: string;
  condition: string;
  status: string | null;
  at: Date;
}

// Fila de la base a operación del dominio. La base ya valida el dominio con
// CHECK; Zod lo vuelve a comprobar al salir para que la API nunca devuelva
// algo que el contrato no describe.
export function toOp(row: Pick<EventRow, 'op' | 'tooth' | 'surface' | 'condition' | 'status'>): FindingOp {
  const scoped = row.surface
    ? { scope: 'surface', tooth: row.tooth, surface: row.surface, condition: row.condition }
    : { scope: 'tooth', tooth: row.tooth, condition: row.condition };
  return findingOpSchema.parse(
    row.op === 'record' ? { op: 'record', finding: { ...scoped, status: row.status } } : { op: 'remove', key: scoped },
  );
}

function toFinding(row: { tooth: number; surface: string; condition: string; status: string }): Finding {
  const op = toOp({ op: 'record', ...row });
  if (op.op !== 'record') throw new Error('unreachable');
  return op.finding;
}

function opColumns(op: FindingOp) {
  const target = op.op === 'record' ? op.finding : op.key;
  return {
    op: op.op,
    tooth: target.tooth,
    surface: target.scope === 'surface' ? target.surface : '',
    condition: target.condition,
    status: op.op === 'record' ? op.finding.status : null,
  };
}

// Odontograma de un paciente: estado actual (proyección), historial de
// eventos con su autor y consultas. Todo con alcance de clínica: RLS en la base
// y el filtro explícito por clinicId en cada consulta (docs/adr/0003).
@Injectable()
export class ChartService {
  constructor(private readonly clinicDb: ClinicDb) {}

  chart(session: SessionContext, patientId: string): Promise<Chart> {
    return this.clinicDb.run(session, async (tx) => {
      await this.requirePatient(tx, session, patientId);
      return this.readChart(tx, session, patientId);
    });
  }

  createVisit(session: SessionContext, patientId: string): Promise<Visit> {
    return this.clinicDb.run(session, async (tx) => {
      await this.requirePatient(tx, session, patientId);
      const visit = await tx.visit.create({
        // La fecha es la de la clínica, no la del servidor (UTC).
        data: {
          clinicId: session.clinicId,
          patientId,
          dentistId: session.userId,
          visitedOn: new Date(`${civilDate()}T00:00:00Z`),
        },
      });
      const names = await this.memberNames(tx);
      await tx.auditLog.create({
        data: {
          clinicId: session.clinicId,
          actorId: session.userId,
          action: 'visit.create',
          entityType: 'patient',
          entityId: patientId,
        },
      });
      return {
        id: visit.id,
        visitedOn: visit.visitedOn.toISOString().slice(0, 10),
        dentistName: names.get(visit.dentistId) ?? '',
      };
    });
  }

  // Registra un lote de operaciones. Idempotente por batchId: si el lote ya
  // entró (la red repitió la petición), no se duplica nada y se devuelve el
  // odontograma actual. Los eventos alimentan la proyección por trigger.
  record(session: SessionContext, patientId: string, input: RecordFindings): Promise<Chart> {
    return this.clinicDb.run(session, async (tx) => {
      await this.requirePatient(tx, session, patientId);
      const visit = await tx.visit.findFirst({
        where: { id: input.visitId, patientId, clinicId: session.clinicId },
        select: { id: true },
      });
      if (!visit) throw new NotFoundException();
      const seen = await tx.findingEvent.findFirst({
        where: { batchId: input.batchId, clinicId: session.clinicId },
        select: { patientId: true },
      });
      if (seen && seen.patientId !== patientId) throw new ConflictException();
      if (!seen) {
        await tx.findingEvent.createMany({
          data: input.ops.map((op, seq) => ({
            clinicId: session.clinicId,
            patientId,
            visitId: visit.id,
            authorId: session.userId,
            batchId: input.batchId,
            seq,
            source: input.source,
            ...opColumns(op),
          })),
        });
        await tx.auditLog.create({
          data: {
            clinicId: session.clinicId,
            actorId: session.userId,
            action: input.source === 'manual' ? 'chart.record' : `chart.record.${input.source}`,
            entityType: 'patient',
            entityId: patientId,
          },
        });
      }
      return this.readChart(tx, session, patientId);
    });
  }

  async findings(tx: ClinicTx, session: SessionContext, patientId: string): Promise<Finding[]> {
    const rows = await tx.findingState.findMany({
      where: { patientId, clinicId: session.clinicId },
      orderBy: [{ tooth: 'asc' }, { surface: 'asc' }, { condition: 'asc' }],
    });
    return rows.map(toFinding);
  }

  async requirePatient(tx: ClinicTx, session: SessionContext, patientId: string): Promise<void> {
    const patient = await tx.patient.findFirst({
      where: { id: patientId, clinicId: session.clinicId },
      select: { id: true },
    });
    // Ajeno o inexistente: el mismo 404 (OWASP API1).
    if (!patient) throw new NotFoundException();
  }

  private async readChart(tx: ClinicTx, session: SessionContext, patientId: string): Promise<Chart> {
    const [findings, events, visits, names] = await Promise.all([
      this.findings(tx, session, patientId),
      tx.findingEvent.findMany({
        where: { patientId, clinicId: session.clinicId },
        orderBy: { id: 'desc' },
        take: HISTORY_LIMIT,
        select: {
          id: true,
          visitId: true,
          authorId: true,
          op: true,
          tooth: true,
          surface: true,
          condition: true,
          status: true,
          source: true,
          at: true,
        },
      }),
      tx.visit.findMany({
        where: { patientId, clinicId: session.clinicId },
        orderBy: [{ visitedOn: 'desc' }, { createdAt: 'desc' }],
      }),
      this.memberNames(tx),
    ]);
    const history: ChartEvent[] = events.map((row) => ({
      id: Number(row.id),
      visitId: row.visitId,
      authorName: names.get(row.authorId) ?? '',
      at: row.at.toISOString(),
      op: toOp(row),
      source: findingSourceSchema.parse(row.source),
    }));
    return {
      findings,
      events: history,
      visits: visits.map((visit) => ({
        id: visit.id,
        visitedOn: visit.visitedOn.toISOString().slice(0, 10),
        dentistName: names.get(visit.dentistId) ?? '',
      })),
    };
  }

  // Nombres de la clínica actual, por la función app_auth.clinic_member_names
  // (la API no puede leer la tabla user).
  async memberNames(tx: ClinicTx): Promise<Map<string, string>> {
    const rows = await tx.$queryRaw<{ user_id: string; name: string }[]>`SELECT * FROM app_auth.clinic_member_names()`;
    return new Map(rows.map((row) => [row.user_id, row.name]));
  }
}
