import { createHash, randomBytes } from 'node:crypto';
import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { buildQuote, treatmentSchema, type CreatedShareLink, type PatientView, type ShareLink } from '@dental/shared';
import { ClinicDb, type ClinicTx } from '../common/clinic-db.service.js';
import type { SessionContext } from '../common/session.js';
import { ChartService } from '../clinical/chart.service.js';
import type { PatientViewClaims } from '../auth/token.service.js';

// Vida del link y bloqueo por intentos fallidos (OWASP API6: la fecha de
// nacimiento tiene unas 36 000 combinaciones; con 5 intentos cada 15 minutos,
// adivinarla por fuerza bruta lleva años).
export const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MS = 15 * 60 * 1000;

export function hashShareToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

type LinkRow = { id: string; createdAt: Date; expiresAt: Date; revokedAt: Date | null; lastOpenedAt: Date | null };

function toLink(row: LinkRow): ShareLink {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    lastOpenedAt: row.lastOpenedAt?.toISOString() ?? null,
  };
}

export type VerifyOutcome =
  | { kind: 'ok'; claims: PatientViewClaims }
  | { kind: 'not_found' }
  | { kind: 'gone' }
  | { kind: 'locked'; retryAfterSeconds: number }
  | { kind: 'wrong_birth_date' };

@Injectable()
export class ShareService {
  constructor(
    private readonly clinicDb: ClinicDb,
    private readonly charts: ChartService,
  ) {}

  create(session: SessionContext, patientId: string): Promise<CreatedShareLink> {
    return this.clinicDb.run(session, async (tx) => {
      await this.charts.requirePatient(tx, session, patientId);
      const token = randomBytes(32).toString('base64url');
      const row = await tx.shareLink.create({
        data: {
          clinicId: session.clinicId,
          patientId,
          tokenHash: hashShareToken(token),
          createdById: session.userId,
          expiresAt: new Date(Date.now() + LINK_TTL_MS),
        },
      });
      await tx.auditLog.create({
        data: {
          clinicId: session.clinicId,
          actorId: session.userId,
          action: 'share_link.create',
          entityType: 'patient',
          entityId: patientId,
        },
      });
      return { ...toLink(row), token };
    });
  }

  list(session: SessionContext, patientId: string): Promise<ShareLink[]> {
    return this.clinicDb.run(session, async (tx) => {
      await this.charts.requirePatient(tx, session, patientId);
      const rows = await tx.shareLink.findMany({
        where: { patientId, clinicId: session.clinicId },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map(toLink);
    });
  }

  revoke(session: SessionContext, linkId: string): Promise<void> {
    return this.clinicDb.run(session, async (tx) => {
      const result = await tx.shareLink.updateMany({
        where: { id: linkId, clinicId: session.clinicId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (result.count === 0) throw new NotFoundException();
      await tx.auditLog.create({
        data: {
          clinicId: session.clinicId,
          actorId: session.userId,
          action: 'share_link.revoke',
          entityType: 'share_link',
          entityId: linkId,
        },
      });
    });
  }

  // Verifica el link y la fecha de nacimiento. Los intentos fallidos se
  // guardan aunque la respuesta sea un error: por eso el resultado sale de la
  // transacción como valor y no como excepción (una excepción la revertiría).
  verify(token: string, birthDate: string): Promise<VerifyOutcome> {
    return this.clinicDb.runForShareToken(hashShareToken(token), async (tx): Promise<VerifyOutcome> => {
      const link = await tx.shareLink.findFirst({ where: { tokenHash: hashShareToken(token) } });
      if (!link) return { kind: 'not_found' };
      const now = Date.now();
      if (link.revokedAt || link.expiresAt.getTime() <= now) return { kind: 'gone' };
      if (link.lockedUntil && link.lockedUntil.getTime() > now) {
        return { kind: 'locked', retryAfterSeconds: Math.ceil((link.lockedUntil.getTime() - now) / 1000) };
      }
      await ClinicDb.setClinic(tx, link.clinicId);
      const patient = await tx.patient.findFirst({
        where: { id: link.patientId, clinicId: link.clinicId },
        select: { birthDate: true },
      });
      if (!patient) return { kind: 'not_found' };
      if (patient.birthDate.toISOString().slice(0, 10) !== birthDate) {
        const attempts = link.failedAttempts + 1;
        const lock = attempts >= MAX_FAILED_ATTEMPTS;
        await tx.shareLink.update({
          where: { id: link.id },
          data: { failedAttempts: lock ? 0 : attempts, lockedUntil: lock ? new Date(now + LOCK_MS) : link.lockedUntil },
        });
        await tx.auditLog.create({
          data: {
            clinicId: link.clinicId,
            action: lock ? 'share_link.locked' : 'share_link.failed',
            entityType: 'share_link',
            entityId: link.id,
          },
        });
        return lock ? { kind: 'locked', retryAfterSeconds: LOCK_MS / 1000 } : { kind: 'wrong_birth_date' };
      }
      await tx.shareLink.update({
        where: { id: link.id },
        data: { failedAttempts: 0, lockedUntil: null, lastOpenedAt: new Date(now) },
      });
      await tx.auditLog.create({
        data: { clinicId: link.clinicId, action: 'share_link.open', entityType: 'share_link', entityId: link.id },
      });
      return { kind: 'ok', claims: { linkId: link.id, clinicId: link.clinicId, patientId: link.patientId } };
    });
  }

  // Lo que ve el paciente. Se vuelve a comprobar el link en cada lectura: si
  // la clínica lo revocó, la sesión corta deja de servir al instante.
  view(claims: PatientViewClaims): Promise<PatientView> {
    const session = { clinicId: claims.clinicId, userId: claims.linkId, role: 'assistant' as const };
    return this.clinicDb.run(session, async (tx) => {
      const link = await tx.shareLink.findFirst({
        where: { id: claims.linkId, clinicId: claims.clinicId, patientId: claims.patientId },
      });
      if (!link || link.revokedAt || link.expiresAt.getTime() <= Date.now())
        throw new HttpException({ code: 'gone' }, HttpStatus.GONE);
      return this.readView(tx, session, claims);
    });
  }

  private async readView(tx: ClinicTx, session: SessionContext, claims: PatientViewClaims): Promise<PatientView> {
    const [clinic, patient, findings, prices] = await Promise.all([
      tx.clinic.findUniqueOrThrow({ where: { id: claims.clinicId }, select: { name: true } }),
      tx.patient.findFirstOrThrow({
        where: { id: claims.patientId, clinicId: claims.clinicId },
        select: { fullName: true },
      }),
      this.charts.findings(tx, session, claims.patientId),
      tx.price.findMany({ where: { clinicId: claims.clinicId } }),
    ]);
    const priceItems = prices.map((row) => ({
      treatment: treatmentSchema.parse(row.treatment),
      priceCents: row.priceCents,
    }));
    return {
      clinicName: clinic.name,
      firstName: patient.fullName.split(' ')[0] ?? patient.fullName,
      findings,
      quote: buildQuote(findings, priceItems),
    };
  }
}
