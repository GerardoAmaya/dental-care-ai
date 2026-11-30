import { Controller, Get, Header, Inject } from '@nestjs/common';
import { Public } from '../common/session.js';
import type { HealthResponse } from '@dental/shared';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { PrismaService } from '../prisma/prisma.service.js';

// Estado de la API y de la base. Siempre 200: el estado va en el cuerpo
// (healthResponseSchema explica por qué).
@Controller('health')
@Public()
export class HealthController {
  // El ping a la base se reutiliza 2 s: muchas consultas seguidas al estado
  // cuestan una sola consulta a la base.
  private lastCheck: { at: number; database: Promise<'up' | 'down'> } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private pingDatabase(): Promise<'up' | 'down'> {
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

  @Get()
  @Header('Cache-Control', 'no-store')
  async check(): Promise<HealthResponse> {
    const database = await this.pingDatabase();
    return {
      status: database === 'up' ? 'ok' : 'degraded',
      checks: { database },
      version: this.config.version,
      uptimeSeconds: Math.round(process.uptime()),
    };
  }
}
