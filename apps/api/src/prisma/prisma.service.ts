import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';

// Cliente de Prisma 7 con el adaptador de node-postgres. Se conecta al primer
// uso, así la API arranca aunque la base todavía no esté lista. Espera hasta
// 15 s por conexión: Neon suspende la base sin tráfico y la primera consulta
// paga el arranque en frío (ADR 0004).
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super({ adapter: new PrismaPg({ connectionString: config.databaseUrl, connectionTimeoutMillis: 15_000 }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
