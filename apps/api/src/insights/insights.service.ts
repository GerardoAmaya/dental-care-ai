import { Injectable } from '@nestjs/common';
import {
  civilDate,
  DASHBOARD_MONTHS,
  type DashboardMonth,
  foldFindings,
  keyOf,
  keyString,
  pendingFindings,
  REMINDER_AFTER_DAYS,
  treatmentFor,
  type Dashboard,
  type FindingOp,
  type Timeline,
} from '@dental/shared';
import { ChartService, toOp } from '../clinical/chart.service.js';
import { ClinicDb } from '../common/clinic-db.service.js';
import type { SessionContext } from '../common/session.js';

const DAY_MS = 24 * 3600_000;

// Llave de un hallazgo guardado en columnas (proyección o ítem de etapa),
// validada con el mismo esquema que el resto.
function rowKey(row: { patientId: string; tooth: number; surface: string; condition: string }): string {
  const op = toOp({ op: 'remove', tooth: row.tooth, surface: row.surface, condition: row.condition, status: null });
  return `${row.patientId}|${keyString(op.op === 'remove' ? op.key : keyOf(op.finding))}`;
}

// Los últimos meses del calendario de la clínica, del más antiguo al actual.
function lastMonths(today: string, count: number): string[] {
  const [year, month] = today.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 - (count - 1 - index), 1));
    return date.toISOString().slice(0, 7);
  });
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

// Línea de tiempo y panel (fase 5). Todo se calcula desde los eventos y las
// etapas: no hay tablas de resumen que puedan desincronizarse.
@Injectable()
export class InsightsService {
  constructor(
    private readonly clinicDb: ClinicDb,
    private readonly charts: ChartService,
  ) {}

  // La boca después de cada consulta: el plegado de todos los eventos de esa
  // consulta y de las anteriores, en el orden en que se registraron.
  timeline(session: SessionContext, patientId: string): Promise<Timeline> {
    return this.clinicDb.run(session, async (tx) => {
      await this.charts.requirePatient(tx, session, patientId);
      const [visits, events, names] = await Promise.all([
        tx.visit.findMany({
          where: { patientId, clinicId: session.clinicId },
          orderBy: [{ visitedOn: 'asc' }, { createdAt: 'asc' }],
        }),
        tx.findingEvent.findMany({
          where: { patientId, clinicId: session.clinicId },
          orderBy: { id: 'asc' },
          select: { visitId: true, op: true, tooth: true, surface: true, condition: true, status: true },
        }),
        this.charts.memberNames(tx),
      ]);
      const byVisit = new Map<string, FindingOp[]>();
      for (const event of events) {
        const ops = byVisit.get(event.visitId) ?? [];
        ops.push(toOp(event));
        byVisit.set(event.visitId, ops);
      }
      const applied: FindingOp[] = [];
      return {
        visits: visits.map((visit) => {
          const ops = byVisit.get(visit.id) ?? [];
          applied.push(...ops);
          return {
            id: visit.id,
            visitedOn: visit.visitedOn.toISOString().slice(0, 10),
            dentistName: names.get(visit.dentistId) ?? '',
            findings: foldFindings(applied),
            changes: ops.length,
          };
        }),
      };
    });
  }

  dashboard(session: SessionContext): Promise<Dashboard> {
    return this.clinicDb.run(session, async (tx) => {
      const where = { clinicId: session.clinicId };
      const [stages, states, visits, patients, visitDays, doneEvents, payments] = await Promise.all([
        tx.planStage.findMany({
          where: { ...where, NOT: { status: 'withdrawn' } },
          include: { items: true, consent: { select: { signedAt: true } } },
        }),
        tx.findingState.findMany({ where }),
        tx.visit.groupBy({ by: ['patientId'], where, _max: { visitedOn: true } }),
        tx.patient.findMany({ where, select: { id: true, fullName: true } }),
        tx.visit.findMany({ where, select: { visitedOn: true } }),
        tx.findingEvent.findMany({ where: { ...where, op: 'record', status: 'done' }, select: { at: true } }),
        tx.payment.findMany({
          where: { ...where, status: 'succeeded' },
          select: { amountCents: true, createdAt: true },
        }),
      ]);

      // Estado actual de cada hallazgo, por paciente y llave.
      const status = new Map(states.map((state) => [rowKey(state), state.status]));
      let proposed = 0;
      let accepted = 0;
      let acceptedNotDone = 0;
      let paidNotDone = 0;
      for (const stage of stages) {
        for (const item of stage.items) {
          proposed += 1;
          if (stage.status !== 'accepted' && stage.status !== 'paid') continue;
          accepted += 1;
          const key = rowKey(item);
          if (status.get(key) === 'done') continue;
          acceptedNotDone += item.priceCents;
          if (stage.status === 'paid') paidNotDone += item.priceCents;
        }
      }

      // Actividad por mes, en el calendario de la clínica.
      const today = civilDate();
      const months = new Map<string, DashboardMonth>(
        lastMonths(today, DASHBOARD_MONTHS).map((month) => [
          month,
          { month, visits: 0, treatmentsDone: 0, signedCents: 0, collectedCents: 0 },
        ]),
      );
      const monthOf = (instant: Date) => months.get(civilDate(instant).slice(0, 7));
      for (const visit of visitDays) {
        const month = months.get(visit.visitedOn.toISOString().slice(0, 7));
        if (month) month.visits += 1;
      }
      for (const event of doneEvents) {
        const month = monthOf(event.at);
        if (month) month.treatmentsDone += 1;
      }
      for (const stage of stages) {
        if (!stage.consent) continue;
        const month = monthOf(stage.consent.signedAt);
        if (month) month.signedCents += stage.items.reduce((sum, item) => sum + item.priceCents, 0);
      }
      for (const payment of payments) {
        const month = monthOf(payment.createdAt);
        if (month) month.collectedCents += payment.amountCents;
      }

      // Pacientes con tratamientos pendientes y sin consulta reciente.
      const findingsByPatient = new Map<string, typeof states>();
      for (const state of states) {
        const list = findingsByPatient.get(state.patientId) ?? [];
        list.push(state);
        findingsByPatient.set(state.patientId, list);
      }
      const names = new Map(patients.map((patient) => [patient.id, patient.fullName]));
      const reminders: Dashboard['reminders'] = [];
      for (const visit of visits) {
        const last = visit._max.visitedOn?.toISOString().slice(0, 10);
        if (!last) continue;
        const daysSince = daysBetween(last, today);
        if (daysSince < REMINDER_AFTER_DAYS) continue;
        const findings = (findingsByPatient.get(visit.patientId) ?? []).map((state) =>
          toOp({ op: 'record', ...state }),
        );
        const pending = pendingFindings(findings.flatMap((op) => (op.op === 'record' ? [op.finding] : []))).filter(
          (finding) => treatmentFor(finding) !== null,
        );
        if (pending.length === 0) continue;
        reminders.push({
          patientId: visit.patientId,
          fullName: names.get(visit.patientId) ?? '',
          lastVisitOn: last,
          daysSince,
          pendingCount: pending.length,
        });
      }
      reminders.sort((a, b) => b.daysSince - a.daysSince);

      // Planes abiertos: pendientes por paciente y dinero por firmar o pagar.
      const lastVisit = new Map(
        visits.flatMap((visit) =>
          visit._max.visitedOn ? [[visit.patientId, visit._max.visitedOn.toISOString().slice(0, 10)] as const] : [],
        ),
      );
      const money = new Map<string, { toSign: number; toPay: number }>();
      for (const stage of stages) {
        if (stage.status !== 'proposed' && stage.status !== 'accepted') continue;
        const entry = money.get(stage.patientId) ?? { toSign: 0, toPay: 0 };
        const total = stage.items.reduce((sum, item) => sum + item.priceCents, 0);
        if (stage.status === 'proposed') entry.toSign += total;
        else entry.toPay += total;
        money.set(stage.patientId, entry);
      }
      const openPlans: Dashboard['openPlans'] = [];
      for (const patient of patients) {
        const findings = (findingsByPatient.get(patient.id) ?? []).flatMap((state) => {
          const op = toOp({ op: 'record', ...state });
          return op.op === 'record' ? [op.finding] : [];
        });
        const pendingCount = pendingFindings(findings).filter((finding) => treatmentFor(finding) !== null).length;
        const { toSign, toPay } = money.get(patient.id) ?? { toSign: 0, toPay: 0 };
        if (pendingCount === 0 && toSign === 0 && toPay === 0) continue;
        const last = lastVisit.get(patient.id) ?? null;
        openPlans.push({
          patientId: patient.id,
          fullName: patient.fullName,
          lastVisitOn: last,
          daysSince: last === null ? null : daysBetween(last, today),
          pendingCount,
          toSignCents: toSign,
          toPayCents: toPay,
        });
      }
      openPlans.sort((a, b) => b.toSignCents + b.toPayCents - (a.toSignCents + a.toPayCents));

      return {
        months: [...months.values()],
        openPlans: openPlans.slice(0, 50),
        acceptance: { proposed, accepted, rate: proposed === 0 ? null : accepted / proposed },
        acceptedNotDoneCents: acceptedNotDone,
        paidNotDoneCents: paidNotDone,
        reminders: reminders.slice(0, 20),
      };
    });
  }
}
