import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { SessionUser } from '@dental/shared';
import { ClinicDb } from '../common/clinic-db.service.js';
import type { SessionContext } from '../common/session.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { AuthRepository } from './auth.repository.js';
import { PasswordService } from './password.service.js';
import { REFRESH_TTL_SECONDS, TokenService } from './token.service.js';

export interface IssuedTokens {
  access: string;
  refresh: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger('AuthService');

  constructor(
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly clinicDb: ClinicDb,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // Correo inexistente y contraseña equivocada dan el mismo 401 y tardan lo
  // mismo (PasswordService.verify), para no delatar qué correos existen.
  async login(email: string, password: string): Promise<IssuedTokens> {
    const row = await this.repository.loginLookup(email);
    const ok = await this.passwords.verify(row?.password_hash, password);
    if (!row || !ok) throw new UnauthorizedException();
    return this.startSession({ userId: row.user_id, clinicId: row.clinic_id, role: row.role }, 'auth.login');
  }

  // Demo de un clic: sesión normal del usuario ficticio de la semilla.
  async demo(): Promise<IssuedTokens> {
    if (!this.config.auth.demoEnabled) throw new NotFoundException();
    const row = await this.repository.loginLookup(this.config.auth.demoEmail);
    if (!row) throw new ServiceUnavailableException();
    return this.startSession({ userId: row.user_id, clinicId: row.clinic_id, role: row.role }, 'auth.demo');
  }

  async refresh(refreshToken: string | undefined): Promise<IssuedTokens> {
    if (!refreshToken) throw new UnauthorizedException();
    const next = this.tokens.newRefreshToken();
    const result = await this.repository.rotateRefresh(
      this.tokens.hashRefresh(refreshToken),
      next.hash,
      this.refreshExpiry(),
    );
    if (result.status !== 'ok' || !result.userId) {
      // Reuso de un token ya usado: posible robo. Se registra sin el token.
      if (result.status === 'reused' && result.userId) await this.auditReuse(result.userId);
      throw new UnauthorizedException();
    }
    const profile = await this.repository.profile(result.userId);
    if (!profile) throw new UnauthorizedException();
    const access = await this.tokens.signAccess({
      userId: profile.user_id,
      clinicId: profile.clinic_id,
      role: profile.role,
    });
    return { access, refresh: next.token };
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (refreshToken) await this.repository.revokeFamily(this.tokens.hashRefresh(refreshToken));
  }

  async me(session: SessionContext): Promise<SessionUser> {
    const profile = await this.repository.profile(session.userId);
    if (!profile) throw new UnauthorizedException();
    const clinic = await this.clinicDb.run(session, (tx) =>
      tx.clinic.findUniqueOrThrow({ where: { id: session.clinicId }, select: { id: true, name: true } }),
    );
    return {
      id: profile.user_id,
      name: profile.name,
      email: profile.email,
      role: profile.role,
      locale: profile.locale,
      clinic,
    };
  }

  private async startSession(session: SessionContext, action: string): Promise<IssuedTokens> {
    const refresh = this.tokens.newRefreshToken();
    await this.repository.issueRefresh(session.userId, randomUUID(), refresh.hash, this.refreshExpiry());
    await this.clinicDb.run(session, (tx) =>
      tx.auditLog.create({
        data: {
          clinicId: session.clinicId,
          actorId: session.userId,
          action,
          entityType: 'user',
          entityId: session.userId,
        },
      }),
    );
    return { access: await this.tokens.signAccess(session), refresh: refresh.token };
  }

  private async auditReuse(userId: string): Promise<void> {
    const profile = await this.repository.profile(userId);
    if (!profile) return;
    this.logger.warn(`Reuso de refresh token: familia revocada (usuario ${userId})`);
    await this.clinicDb.run({ clinicId: profile.clinic_id }, (tx) =>
      tx.auditLog.create({
        data: {
          clinicId: profile.clinic_id,
          actorId: userId,
          action: 'auth.refresh_reuse',
          entityType: 'user',
          entityId: userId,
        },
      }),
    );
  }

  private refreshExpiry(): Date {
    return new Date(Date.now() + REFRESH_TTL_SECONDS * 1000);
  }
}
