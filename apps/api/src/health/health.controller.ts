import { Controller, Get, Header, Inject } from '@nestjs/common';
import { Public } from '../common/session.js';
import type { HealthResponse } from '@dental/shared';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { DatabasePing } from './database-ping.service.js';

// Estado de la API y de la base. Siempre 200: el estado va en el cuerpo
// (healthResponseSchema explica por qué).
@Controller('health')
@Public()
export class HealthController {
  constructor(
    private readonly database: DatabasePing,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async check(): Promise<HealthResponse> {
    const database = await this.database.check();
    return {
      status: database === 'up' ? 'ok' : 'degraded',
      checks: { database },
      version: this.config.version,
      uptimeSeconds: Math.round(process.uptime()),
    };
  }
}
