import { Controller, Get, Header, HttpCode } from '@nestjs/common';
import { RateLimit } from '../common/rate-limit.js';
import { Public } from '../common/session.js';
import { DatabasePing } from './database-ping.service.js';

// La portada y el login la llaman al abrirse (ADR 0020): Cloud Run enciende la
// API y Neon despierta la base mientras el visitante lee, no cuando toca
// "Probar la demo". Pública porque el visitante aún no tiene sesión; no
// devuelve nada y tiene límite por IP.
@Controller('wake')
@Public()
export class WakeController {
  constructor(private readonly database: DatabasePing) {}

  @Get()
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @RateLimit({ limit: 30, windowMs: 60_000, by: 'ip' })
  async wake(): Promise<void> {
    await this.database.check();
  }
}
