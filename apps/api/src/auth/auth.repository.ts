import { Injectable } from '@nestjs/common';
import type { Role } from '@dental/shared';
import { PrismaService } from '../prisma/prisma.service.js';

// Acceso a las funciones app_auth.* de la base. La API no puede leer las
// tablas user ni refresh_token: solo ejecutar estas funciones (migración
// auth_and_rls).

export interface LoginRow {
  user_id: string;
  clinic_id: string;
  role: Role;
  password_hash: string;
}

export interface ProfileRow {
  user_id: string;
  clinic_id: string;
  role: Role;
  name: string;
  email: string;
  locale: 'es' | 'en';
}

export type RotateStatus = 'ok' | 'reused' | 'revoked' | 'expired' | 'invalid';

@Injectable()
// Las funciones que devuelven void van con $executeRaw: $queryRaw no sabe leer
// una columna de tipo void.
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  async loginLookup(email: string): Promise<LoginRow | undefined> {
    const rows = await this.prisma.$queryRaw<LoginRow[]>`SELECT * FROM app_auth.login_lookup(${email})`;
    return rows[0];
  }

  async profile(userId: string): Promise<ProfileRow | undefined> {
    const rows = await this.prisma.$queryRaw<ProfileRow[]>`SELECT * FROM app_auth.user_profile(${userId}::uuid)`;
    return rows[0];
  }

  async issueRefresh(userId: string, familyId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await this.prisma
      .$executeRaw`SELECT app_auth.issue_refresh(${userId}::uuid, ${familyId}::uuid, ${tokenHash}, ${expiresAt})`;
  }

  async rotateRefresh(
    tokenHash: string,
    newHash: string,
    newExpiresAt: Date,
  ): Promise<{ status: RotateStatus; userId: string | null }> {
    const rows = await this.prisma.$queryRaw<{ status: RotateStatus; user_id: string | null }[]>`
      SELECT * FROM app_auth.rotate_refresh(${tokenHash}, ${newHash}, ${newExpiresAt})`;
    const row = rows[0];
    return { status: row?.status ?? 'invalid', userId: row?.user_id ?? null };
  }

  async revokeFamily(tokenHash: string): Promise<void> {
    await this.prisma.$executeRaw`SELECT app_auth.revoke_family(${tokenHash})`;
  }
}
