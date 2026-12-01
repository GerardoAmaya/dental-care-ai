import { z } from 'zod';
import { compareFindings, keyOf, keyString } from './chart.js';
import { findingSchema, type Finding } from './findings.js';

// Línea de tiempo y panel de la clínica (fase 5, PLAN.md).

// La boca después de cada consulta, calculada desde los eventos: no se guarda
// ninguna copia del estado (docs/adr/0012).
export const timelineVisitSchema = z.object({
  id: z.uuid(),
  visitedOn: z.iso.date(),
  dentistName: z.string(),
  findings: z.array(findingSchema),
  // Cuántas operaciones se registraron en esa consulta.
  changes: z.number().int().nonnegative(),
});
export type TimelineVisit = z.infer<typeof timelineVisitSchema>;

export const timelineSchema = z.object({ visits: z.array(timelineVisitSchema) });
export type Timeline = z.infer<typeof timelineSchema>;

// Diferencia entre dos estados de la boca, para comparar consultas.
export type FindingChange =
  | { kind: 'added'; finding: Finding }
  | { kind: 'removed'; finding: Finding }
  | { kind: 'status'; finding: Finding; from: Finding['status'] };

export function diffFindings(before: readonly Finding[], after: readonly Finding[]): FindingChange[] {
  const previous = new Map(before.map((finding) => [keyString(keyOf(finding)), finding]));
  const next = new Map(after.map((finding) => [keyString(keyOf(finding)), finding]));
  const changes: FindingChange[] = [];
  for (const [key, finding] of next) {
    const old = previous.get(key);
    if (!old) changes.push({ kind: 'added', finding });
    else if (old.status !== finding.status) changes.push({ kind: 'status', finding, from: old.status });
  }
  for (const [key, finding] of previous) if (!next.has(key)) changes.push({ kind: 'removed', finding });
  return changes.sort((a, b) => compareFindings(a.finding, b.finding));
}

// Días sin consulta a partir de los cuales un paciente con plan pendiente
// aparece para recordarle.
export const REMINDER_AFTER_DAYS = 30;

// Meses que devuelve el panel (el actual incluido); la web muestra 6 o 12.
export const DASHBOARD_MONTHS = 12;

// Actividad de un mes del calendario de la clínica (AAAA-MM).
export const dashboardMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  visits: z.number().int().nonnegative(),
  // Tratamientos marcados como realizados ese mes.
  treatmentsDone: z.number().int().nonnegative(),
  // Valor de las etapas firmadas ese mes.
  signedCents: z.number().int().nonnegative(),
  // Pagos confirmados ese mes.
  collectedCents: z.number().int().nonnegative(),
});
export type DashboardMonth = z.infer<typeof dashboardMonthSchema>;

// Paciente con algo abierto: tratamientos pendientes o etapas sin firmar o
// sin pagar.
export const openPlanSchema = z.object({
  patientId: z.uuid(),
  fullName: z.string(),
  lastVisitOn: z.iso.date().nullable(),
  daysSince: z.number().int().nonnegative().nullable(),
  pendingCount: z.number().int().nonnegative(),
  toSignCents: z.number().int().nonnegative(),
  toPayCents: z.number().int().nonnegative(),
});
export type OpenPlan = z.infer<typeof openPlanSchema>;

export const dashboardSchema = z.object({
  // Del mes más antiguo al actual.
  months: z.array(dashboardMonthSchema).length(DASHBOARD_MONTHS),
  openPlans: z.array(openPlanSchema),
  // Ítems aceptados (firmados o pagados) entre ítems propuestos en etapas.
  acceptance: z.object({
    proposed: z.number().int().nonnegative(),
    accepted: z.number().int().nonnegative(),
    rate: z.number().min(0).max(1).nullable(),
  }),
  // Dinero en tratamientos aceptados que todavía no se hicieron.
  acceptedNotDoneCents: z.number().int().nonnegative(),
  // De eso, lo que ya está pagado.
  paidNotDoneCents: z.number().int().nonnegative(),
  reminders: z.array(
    z.object({
      patientId: z.uuid(),
      fullName: z.string(),
      lastVisitOn: z.iso.date(),
      daysSince: z.number().int().nonnegative(),
      pendingCount: z.number().int().positive(),
    }),
  ),
});
export type Dashboard = z.infer<typeof dashboardSchema>;
