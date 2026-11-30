import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface ClinicScope {
  clinicId: string;
}

export type ClinicTx = Prisma.TransactionClient;

// Única puerta a los datos de una clínica (docs/adr/0003). Abre una
// transacción y fija app.clinic_id con set_config(..., true), que equivale a
// SET LOCAL: vive solo en esta transacción y no se filtra a otra petición que
// reciba la misma conexión del pool. Las políticas RLS hacen el resto.
@Injectable()
export class ClinicDb {
  constructor(private readonly prisma: PrismaService) {}

  run<T>(scope: ClinicScope, work: (tx: ClinicTx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.clinic_id', ${scope.clinicId}, true)`;
      return work(tx);
    });
  }
}
