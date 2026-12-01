import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface Hit {
  count: number;
  resetAt: number;
}

// Tope de llaves en memoria. Al llenarse se descartan las más viejas: fallar
// cerrado aquí bloquearía el login de todos (pentest 2026-11-29).
export const MAX_KEYS = 10_000;

// Contador en memoria, por instancia. Es el de pruebas y desarrollo, y el
// respaldo si la base no responde.
export class MemoryCounter {
  private readonly hits = new Map<string, Hit>();

  hit(key: string, windowMs: number): Hit {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      if (entry) this.hits.delete(key);
      this.makeRoom(now);
      const fresh = { count: 1, resetAt: now + windowMs };
      this.hits.set(key, fresh);
      return fresh;
    }
    entry.count += 1;
    return entry;
  }

  // Primero se quitan las vencidas; si no alcanza, las más viejas (un Map
  // recorre en orden de inserción).
  private makeRoom(now: number): void {
    if (this.hits.size < MAX_KEYS) return;
    for (const [key, entry] of this.hits) if (entry.resetAt <= now) this.hits.delete(key);
    for (const key of this.hits.keys()) {
      if (this.hits.size < MAX_KEYS) break;
      this.hits.delete(key);
    }
  }

  get size(): number {
    return this.hits.size;
  }
}

// Contador de golpes por llave y ventana. Con RATE_LIMIT_STORE=database (por
// defecto en producción) vive en PostgreSQL y lo comparten todas las
// instancias de Cloud Run; la API solo llama app_limits.hit(), y la llave se
// guarda como SHA-256 (ni la IP ni el correo quedan en claro).
@Injectable()
export class RateLimitStore {
  private readonly logger = new Logger('RateLimitStore');
  readonly memory = new MemoryCounter();
  private failures = 0;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async hit(key: string, windowMs: number): Promise<Hit> {
    if (this.config.rateLimitStore === 'memory') return this.memory.hit(key, windowMs);
    const keyHash = createHash('sha256').update(key).digest('hex');
    try {
      const rows = await this.prisma.$queryRaw<{ hits: number; reset_at: Date }[]>`
        SELECT hits, reset_at FROM app_limits.hit(${keyHash}, ${Math.round(windowMs)}::integer)`;
      const row = rows[0]!;
      // Limpieza ocasional de ventanas vencidas, sin esperar el resultado.
      if (Math.random() < 0.01) void this.prisma.$queryRaw`SELECT app_limits.prune()`.catch(() => undefined);
      this.failures = 0;
      return { count: row.hits, resetAt: row.reset_at.getTime() };
    } catch {
      // Sin base, el límite sigue en memoria: mejor un límite por instancia
      // que ninguno, y mejor que bloquear a todos.
      if (this.failures++ % 100 === 0) this.logger.warn('Límite compartido no disponible; se usa el de memoria');
      return this.memory.hit(key, windowMs);
    }
  }
}
