import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

// Ping a la base compartido por /health y /v1/wake. Se reutiliza 2 s: muchas
// consultas seguidas cuestan una sola consulta a la base.
@Injectable()
export class DatabasePing {
  private lastCheck: { at: number; database: Promise<'up' | 'down'> } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  check(): Promise<'up' | 'down'> {
    const now = Date.now();
    if (!this.lastCheck || now - this.lastCheck.at > 2000) {
      this.lastCheck = {
        at: now,
        database: this.prisma.$queryRaw`SELECT 1`.then(
          () => 'up' as const,
          () => 'down' as const,
        ),
      };
    }
    return this.lastCheck.database;
  }
}
