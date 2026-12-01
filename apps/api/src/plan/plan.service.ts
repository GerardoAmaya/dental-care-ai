import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  buildQuote,
  findingKeySchema,
  keyOf,
  keyString,
  MAX_SIGNATURE_BYTES,
  MAX_STAGES,
  treatmentSchema,
  type Checkout,
  type CheckoutRequest,
  type CreateStage,
  type Finding,
  type FindingKey,
  type PatientPlan,
  type PlanStage,
  type SignConsent,
  type TreatmentPlan,
} from '@dental/shared';
import type { PatientViewClaims } from '../auth/token.service.js';
import { ChartService } from '../clinical/chart.service.js';
import { PricesService } from '../clinical/prices.service.js';
import { ClinicDb, type ClinicTx } from '../common/clinic-db.service.js';
import type { SessionContext } from '../common/session.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { buildSignedConsent, developmentCertificate } from './consent-pdf.js';
import {
  InvalidWebhookError,
  PAYMENT_PROVIDER,
  type Charged,
  type PaymentProvider,
  type ProviderStatus,
} from './payments.js';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Tope del lienzo de la firma (ancho por alto, en píxeles del PNG). Un PNG
// pequeño puede declarar dimensiones enormes y, al decodificarse para el PDF,
// usar cientos de MB (revisión de seguridad del 30 de noviembre de 2026).
export const MAX_SIGNATURE_WIDTH = 2400;
export const MAX_SIGNATURE_HEIGHT = 1200;

// Firma válida: PNG, dentro del tope de bytes, con su cabecera IHDR al inicio
// y dimensiones razonables. Se lee la cabecera antes de decodificar nada.
export function validSignature(png: Buffer): boolean {
  if (png.length > MAX_SIGNATURE_BYTES || png.length < 33) return false;
  if (!png.subarray(0, 8).equals(PNG_MAGIC) || png.toString('latin1', 12, 16) !== 'IHDR') return false;
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  return width > 0 && height > 0 && width <= MAX_SIGNATURE_WIDTH && height <= MAX_SIGNATURE_HEIGHT;
}

type StageRow = {
  id: string;
  name: string;
  position: number;
  status: string;
  items: { id: string; tooth: number; surface: string; condition: string; treatment: string; priceCents: number }[];
  consent: { signerName: string; signedAt: Date; pdfSha256: string } | null;
};

function itemKey(item: { tooth: number; surface: string; condition: string }): FindingKey {
  return findingKeySchema.parse(
    item.surface
      ? { scope: 'surface', tooth: item.tooth, surface: item.surface, condition: item.condition }
      : { scope: 'tooth', tooth: item.tooth, condition: item.condition },
  );
}

// Fila a etapa del contrato. "Hecho" sale del odontograma: un ítem está hecho
// cuando su hallazgo figura como realizado.
function toStage(row: StageRow, findings: readonly Finding[]): PlanStage {
  const doneKeys = new Set(
    findings.filter((finding) => finding.status === 'done').map((finding) => keyString(keyOf(finding))),
  );
  const items = row.items.map((item) => {
    const key = itemKey(item);
    return {
      id: item.id,
      key,
      treatment: treatmentSchema.parse(item.treatment),
      priceCents: item.priceCents,
      done: doneKeys.has(keyString(key)),
    };
  });
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    status: row.status as PlanStage['status'],
    items,
    totalCents: items.reduce((sum, item) => sum + item.priceCents, 0),
    consent: row.consent
      ? {
          signerName: row.consent.signerName,
          signedAt: row.consent.signedAt.toISOString(),
          sha256: row.consent.pdfSha256,
        }
      : null,
    done: items.length > 0 && items.every((item) => item.done),
  };
}

const STAGE_INCLUDE = {
  items: { orderBy: [{ tooth: 'asc' as const }, { surface: 'asc' as const }] },
  consent: { select: { signerName: true, signedAt: true, pdfSha256: true } },
};

// Etapas del plan, consentimiento y pago (fase 4). El paciente actúa con su
// sesión del link (claims) y la clínica con la suya; las dos pasan por RLS.
@Injectable()
export class PlanService {
  private readonly logger = new Logger('PlanService');

  constructor(
    private readonly clinicDb: ClinicDb,
    private readonly charts: ChartService,
    private readonly prices: PricesService,
    @Inject(PAYMENT_PROVIDER) private readonly payments: PaymentProvider | null,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // --- Clínica -------------------------------------------------------------

  plan(session: SessionContext, patientId: string): Promise<TreatmentPlan> {
    return this.clinicDb.run(session, async (tx) => {
      await this.charts.requirePatient(tx, session, patientId);
      const findings = await this.charts.findings(tx, session, patientId);
      const [rows, priceList] = await Promise.all([
        this.stageRows(tx, session.clinicId, patientId),
        this.prices.listIn(tx, session),
      ]);
      const taken = this.takenKeys(rows);
      const quote = buildQuote(findings, priceList.items);
      return {
        stages: rows.map((row) => toStage(row, findings)),
        unassigned: quote.items.filter((item) => !taken.has(item.key)),
        payments: this.payments !== null,
      };
    });
  }

  // Arma una etapa con ítems pendientes del presupuesto y su precio de hoy.
  async createStage(session: SessionContext, patientId: string, input: CreateStage): Promise<TreatmentPlan> {
    await this.clinicDb.run(session, async (tx) => {
      await this.charts.requirePatient(tx, session, patientId);
      const findings = await this.charts.findings(tx, session, patientId);
      const [rows, priceList] = await Promise.all([
        this.stageRows(tx, session.clinicId, patientId),
        this.prices.listIn(tx, session),
      ]);
      if (rows.filter((row) => row.status !== 'withdrawn').length >= MAX_STAGES) throw new ConflictException();
      const taken = this.takenKeys(rows);
      const available = new Map(buildQuote(findings, priceList.items).items.map((item) => [item.key, item]));
      const keys = [...new Set(input.keys)];
      const items = keys.map((key) => available.get(key));
      // Cada ítem debe estar pendiente, con precio y en ninguna otra etapa.
      if (items.some((item) => !item || item.priceCents === null || taken.has(item.key))) {
        throw new HttpException({ code: 'invalid_request' }, HttpStatus.BAD_REQUEST);
      }
      const stage = await tx.planStage.create({
        data: {
          clinicId: session.clinicId,
          patientId,
          name: input.name,
          position: rows.length === 0 ? 0 : Math.max(...rows.map((row) => row.position)) + 1,
          createdById: session.userId,
        },
      });
      await tx.planItem.createMany({
        data: items.map((item) => ({
          clinicId: session.clinicId,
          patientId,
          stageId: stage.id,
          tooth: item!.finding.tooth,
          surface: item!.finding.scope === 'surface' ? item!.finding.surface : '',
          condition: item!.finding.condition,
          treatment: item!.treatment,
          priceCents: item!.priceCents!,
        })),
      });
      await this.audit(tx, session, 'plan.stage.create', patientId);
    });
    return this.plan(session, patientId);
  }

  // Retira una etapa que todavía no se firmó; sus ítems vuelven a quedar libres.
  async withdraw(session: SessionContext, stageId: string): Promise<TreatmentPlan> {
    const patientId = await this.clinicDb.run(session, async (tx) => {
      const stage = await tx.planStage.findFirst({ where: { id: stageId, clinicId: session.clinicId } });
      if (!stage) throw new NotFoundException();
      if (stage.status !== 'proposed') throw new ConflictException();
      await tx.planStage.update({ where: { id: stage.id }, data: { status: 'withdrawn', updatedAt: new Date() } });
      await this.audit(tx, session, 'plan.stage.withdraw', stage.patientId);
      return stage.patientId;
    });
    return this.plan(session, patientId);
  }

  consentPdf(session: SessionContext, stageId: string): Promise<Buffer> {
    return this.clinicDb.run(session, async (tx) => {
      const consent = await tx.consent.findFirst({ where: { stageId, clinicId: session.clinicId } });
      if (!consent) throw new NotFoundException();
      await this.audit(tx, session, 'consent.read', consent.patientId);
      return Buffer.from(consent.pdf);
    });
  }

  // --- Paciente ------------------------------------------------------------

  // reconcile: el paciente vuelve de la página de pago; solo entonces se
  // consulta al proveedor (cada consulta es una llamada a Stripe).
  async patientPlan(claims: PatientViewClaims, reconcile = false): Promise<PatientPlan> {
    if (reconcile) await this.reconcile(claims);
    return this.asPatient(claims, async (tx, session) => {
      const findings = await this.charts.findings(tx, session, claims.patientId);
      const rows = await this.stageRows(tx, claims.clinicId, claims.patientId);
      return {
        stages: rows.filter((row) => row.status !== 'withdrawn').map((row) => toStage(row, findings)),
        payments: this.payments !== null,
      };
    });
  }

  // Firma de una etapa: valida el trazo, arma y sella el PDF, y lo guarda junto
  // con el cambio de estado en la misma transacción.
  sign(claims: PatientViewClaims, stageId: string, input: SignConsent, ip: string | null): Promise<PatientPlan> {
    const signature = Buffer.from(input.signature.slice(input.signature.indexOf(',') + 1), 'base64');
    if (!validSignature(signature)) {
      throw new HttpException({ code: 'invalid_request' }, HttpStatus.BAD_REQUEST);
    }
    return this.asPatient(claims, async (tx, session) => {
      const stage = await this.patientStage(tx, claims, stageId);
      if (stage.status !== 'proposed') throw new ConflictException();
      const [patient, clinic] = await Promise.all([
        tx.patient.findFirstOrThrow({ where: { id: claims.patientId, clinicId: claims.clinicId } }),
        tx.clinic.findFirstOrThrow({ where: { id: claims.clinicId } }),
      ]);
      const findings = await this.charts.findings(tx, session, claims.patientId);
      const view = toStage(stage, findings);
      const signedAt = new Date();
      const { pdf, sha256 } = await buildSignedConsent(
        {
          locale: input.locale,
          clinicName: clinic.name,
          patientName: patient.fullName,
          stageName: stage.name,
          items: view.items.map((item) => ({ key: item.key, treatment: item.treatment, priceCents: item.priceCents })),
          totalCents: view.totalCents,
          signerName: input.signerName,
          signature,
          signedAt,
          ip,
        },
        this.certificate(),
      );
      await tx.consent.create({
        data: {
          clinicId: claims.clinicId,
          patientId: claims.patientId,
          stageId: stage.id,
          signerName: input.signerName,
          signedAt,
          ip,
          pdf: new Uint8Array(pdf),
          pdfSha256: sha256,
        },
      });
      await tx.planStage.update({ where: { id: stage.id }, data: { status: 'accepted', updatedAt: signedAt } });
      await tx.auditLog.create({
        data: { clinicId: claims.clinicId, action: 'consent.sign', entityType: 'patient', entityId: claims.patientId },
      });
      const rows = await this.stageRows(tx, claims.clinicId, claims.patientId);
      return {
        stages: rows.filter((row) => row.status !== 'withdrawn').map((row) => toStage(row, findings)),
        payments: this.payments !== null,
      };
    });
  }

  patientConsentPdf(claims: PatientViewClaims, stageId: string): Promise<Buffer> {
    return this.asPatient(claims, async (tx) => {
      const consent = await tx.consent.findFirst({
        where: { stageId, clinicId: claims.clinicId, patientId: claims.patientId },
      });
      if (!consent) throw new NotFoundException();
      return Buffer.from(consent.pdf);
    });
  }

  // Pago de una etapa firmada. Idempotente por intento: el mismo
  // idempotencyKey devuelve el mismo cobro, nunca uno nuevo.
  async checkout(claims: PatientViewClaims, stageId: string, input: CheckoutRequest): Promise<Checkout> {
    const provider = this.payments;
    if (!provider) throw new HttpException({ code: 'service_unavailable' }, HttpStatus.SERVICE_UNAVAILABLE);
    const prepared = await this.asPatient(claims, async (tx, session) => {
      const stage = await this.patientStage(tx, claims, stageId);
      if (stage.status === 'paid') return { done: true as const };
      if (stage.status !== 'accepted') throw new ConflictException();
      const findings = await this.charts.findings(tx, session, claims.patientId);
      const view = toStage(stage, findings);
      const existing = await tx.payment.findFirst({
        where: { idempotencyKey: input.idempotencyKey, clinicId: claims.clinicId },
      });
      if (existing && existing.stageId !== stage.id) throw new ConflictException();
      // Un intento nuevo cierra los anteriores que sigan abiertos.
      const open = await tx.payment.findMany({
        where: { stageId: stage.id, clinicId: claims.clinicId, status: 'pending', NOT: { id: existing?.id } },
      });
      // Antes de cerrarlo se pregunta al proveedor: si ya se pagó, se aplica y
      // no se abre otro cobro; si no se puede confirmar el cierre, 409 y el
      // paciente reintenta (nunca dos páginas de pago abiertas a la vez).
      for (const payment of open) {
        if (payment.providerRef) {
          let status: ProviderStatus;
          try {
            status = await provider.status(payment.providerRef);
          } catch {
            throw new ConflictException();
          }
          if (status.kind === 'paid') {
            await this.markPaid(tx, payment.id, status.charged);
            return { done: true as const };
          }
          if (status.kind === 'open' && !(await provider.expire(payment.providerRef))) throw new ConflictException();
        }
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'expired', updatedAt: new Date() } });
      }
      const payment =
        existing ??
        (await tx.payment.create({
          data: {
            clinicId: claims.clinicId,
            patientId: claims.patientId,
            stageId: stage.id,
            provider: provider.name,
            amountCents: view.totalCents,
            idempotencyKey: input.idempotencyKey,
          },
        }));
      return { done: false as const, payment, stageName: stage.name };
    });
    if (prepared.done) return { url: null };

    const web = this.config.webOrigins[0]!;
    const result = await provider.createCheckout({
      paymentId: prepared.payment.id,
      description: prepared.stageName,
      amountCents: prepared.payment.amountCents,
      idempotencyKey: prepared.payment.idempotencyKey,
      successUrl: `${web}/${input.locale}/p?pago=ok`,
      cancelUrl: `${web}/${input.locale}/p?pago=cancelado`,
      locale: input.locale,
    });
    await this.asPatient(claims, async (tx) => {
      await tx.payment.update({
        where: { id: prepared.payment.id },
        data: { providerRef: result.ref, updatedAt: new Date() },
      });
      // El proveedor de pruebas cobra en el acto exactamente el monto pedido.
      if (result.paid) {
        await this.markPaid(tx, prepared.payment.id, { amountCents: prepared.payment.amountCents, currency: 'usd' });
      }
    });
    return { url: result.url };
  }

  // Respaldo del webhook: los intentos abiertos de las últimas dos horas se
  // consultan al proveedor. La consulta va fuera de la transacción; el cambio
  // de estado, dentro, y es idempotente igual que con el webhook.
  private async reconcile(claims: PatientViewClaims): Promise<void> {
    const provider = this.payments;
    if (!provider) return;
    const pending = await this.asPatient(claims, (tx) =>
      tx.payment.findMany({
        where: {
          clinicId: claims.clinicId,
          patientId: claims.patientId,
          status: 'pending',
          providerRef: { not: null },
          createdAt: { gte: new Date(Date.now() - 2 * 3600_000) },
        },
        take: 5,
      }),
    );
    for (const payment of pending) {
      let status: ProviderStatus;
      try {
        status = await provider.status(payment.providerRef!);
      } catch {
        // El proveedor no respondió: queda el webhook.
        continue;
      }
      if (status.kind === 'open') continue;
      await this.asPatient(claims, async (tx) => {
        if (status.kind === 'paid') await this.markPaid(tx, payment.id, status.charged);
        else
          await tx.payment.updateMany({
            where: { id: payment.id, status: 'pending' },
            data: { status: 'expired', updatedAt: new Date() },
          });
      });
    }
  }

  // --- Webhook del proveedor -----------------------------------------------

  async webhook(raw: Buffer, signature: string | undefined): Promise<void> {
    if (!this.payments) throw new NotFoundException();
    let outcome;
    try {
      outcome = await this.payments.parseWebhook(raw, signature);
    } catch (error) {
      if (error instanceof InvalidWebhookError) {
        throw new HttpException({ code: 'invalid_request' }, HttpStatus.BAD_REQUEST);
      }
      throw error;
    }
    if (outcome.kind === 'ignored') return;
    await this.clinicDb.runForPaymentRef(outcome.ref, async (tx) => {
      const payment = await tx.payment.findFirst({ where: { providerRef: outcome.ref } });
      // Un evento de otro intento o de otro sistema: se acepta y se ignora.
      if (!payment) return;
      await ClinicDb.setClinic(tx, payment.clinicId);
      if (outcome.kind === 'paid') await this.markPaid(tx, payment.id, outcome.charged);
      else if (payment.status === 'pending') {
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'expired', updatedAt: new Date() } });
      }
    });
  }

  // Idempotente: un webhook repetido no cambia nada. Si la etapa ya estaba
  // pagada por otro intento, se deja constancia: hay que devolver ese cobro.
  // Lo cobrado tiene que ser exactamente el monto del pago, en dólares.
  private async markPaid(tx: ClinicTx, paymentId: string, charged: Charged): Promise<void> {
    const payment = await tx.payment.findFirstOrThrow({ where: { id: paymentId } });
    if (payment.status === 'succeeded') return;
    if (charged.amountCents !== payment.amountCents || charged.currency !== 'usd') {
      this.logger.error(`Lo cobrado no coincide con el pago ${payment.id}: no se marca como pagado`);
      return;
    }
    const stage = await tx.planStage.findFirstOrThrow({ where: { id: payment.stageId } });
    if (stage.status === 'paid') {
      this.logger.warn(`Cobro duplicado en una etapa ya pagada (pago ${payment.id}): requiere devolución`);
      return;
    }
    await tx.payment.update({ where: { id: payment.id }, data: { status: 'succeeded', updatedAt: new Date() } });
    await tx.planStage.update({ where: { id: stage.id }, data: { status: 'paid', updatedAt: new Date() } });
    await tx.auditLog.create({
      data: {
        clinicId: payment.clinicId,
        action: 'payment.succeeded',
        entityType: 'patient',
        entityId: payment.patientId,
      },
    });
  }

  // --- Apoyo ---------------------------------------------------------------

  private certificate(): { p12: Buffer; password: string } {
    const { certP12, certPassword } = this.config.consent;
    return certP12
      ? { p12: Buffer.from(certP12, 'base64'), password: certPassword }
      : { p12: developmentCertificate(), password: '' };
  }

  // El link debe seguir vigente en cada acción, no solo al abrirlo.
  private asPatient<T>(
    claims: PatientViewClaims,
    work: (tx: ClinicTx, session: SessionContext) => Promise<T>,
  ): Promise<T> {
    const session: SessionContext = { clinicId: claims.clinicId, userId: claims.linkId, role: 'assistant' };
    return this.clinicDb.run(session, async (tx) => {
      const link = await tx.shareLink.findFirst({
        where: { id: claims.linkId, clinicId: claims.clinicId, patientId: claims.patientId },
      });
      if (!link || link.revokedAt || link.expiresAt.getTime() <= Date.now()) {
        throw new HttpException({ code: 'gone' }, HttpStatus.GONE);
      }
      return work(tx, session);
    });
  }

  private async patientStage(tx: ClinicTx, claims: PatientViewClaims, stageId: string): Promise<StageRow> {
    const stage = await tx.planStage.findFirst({
      where: { id: stageId, clinicId: claims.clinicId, patientId: claims.patientId, NOT: { status: 'withdrawn' } },
      include: STAGE_INCLUDE,
    });
    if (!stage) throw new NotFoundException();
    return stage;
  }

  private stageRows(tx: ClinicTx, clinicId: string, patientId: string): Promise<StageRow[]> {
    return tx.planStage.findMany({
      where: { clinicId, patientId },
      orderBy: { position: 'asc' },
      include: STAGE_INCLUDE,
    });
  }

  private takenKeys(rows: StageRow[]): Set<string> {
    return new Set(
      rows
        .filter((row) => row.status !== 'withdrawn')
        .flatMap((row) => row.items.map((item) => keyString(itemKey(item)))),
    );
  }

  private async audit(tx: ClinicTx, session: SessionContext, action: string, patientId: string): Promise<void> {
    await tx.auditLog.create({
      data: { clinicId: session.clinicId, actorId: session.userId, action, entityType: 'patient', entityId: patientId },
    });
  }
}
