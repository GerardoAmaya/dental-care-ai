import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { roleSchema } from '@dental/shared';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import type { SessionContext } from '../common/session.js';

// Access token: JWT corto (15 min), firmado con HS256. Refresh token: valor
// opaco aleatorio de 256 bits; en la base solo se guarda su SHA-256.
export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;

const ISSUER = 'dental-care-ai';
const AUDIENCE = 'dental-care-ai-api';
const PATIENT_AUDIENCE = 'dental-care-ai-patient';
export const PATIENT_VIEW_TTL_SECONDS = 30 * 60;

export interface PatientViewClaims {
  linkId: string;
  clinicId: string;
  patientId: string;
}

const patientClaimsSchema = z.object({ sub: z.uuid(), cid: z.uuid(), pid: z.uuid() });

const claimsSchema = z.object({
  sub: z.uuid(),
  cid: z.uuid(),
  role: roleSchema,
});

@Injectable()
export class TokenService {
  private readonly key: Uint8Array;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.key = new TextEncoder().encode(config.auth.jwtSecret);
  }

  signAccess(session: SessionContext): Promise<string> {
    return new SignJWT({ cid: session.clinicId, role: session.role })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(session.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
      .sign(this.key);
  }

  // null ante cualquier problema (firma, vencimiento, emisor, audiencia,
  // algoritmo, forma de los datos): quien llama responde 401 sin detalles.
  async verifyAccess(token: string): Promise<SessionContext | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
      });
      const claims = claimsSchema.parse(payload);
      return { userId: claims.sub, clinicId: claims.cid, role: claims.role };
    } catch {
      return null;
    }
  }

  // Sesión del paciente con su link: sirve solo para ver ese link (audiencia
  // propia; un token de clínica no la abre ni al revés).
  signPatientView(view: PatientViewClaims): Promise<string> {
    return new SignJWT({ cid: view.clinicId, pid: view.patientId })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(view.linkId)
      .setIssuer(ISSUER)
      .setAudience(PATIENT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${PATIENT_VIEW_TTL_SECONDS}s`)
      .sign(this.key);
  }

  async verifyPatientView(token: string): Promise<PatientViewClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: PATIENT_AUDIENCE,
        algorithms: ['HS256'],
      });
      const claims = patientClaimsSchema.parse(payload);
      return { linkId: claims.sub, clinicId: claims.cid, patientId: claims.pid };
    } catch {
      return null;
    }
  }

  newRefreshToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: this.hashRefresh(token) };
  }

  hashRefresh(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
