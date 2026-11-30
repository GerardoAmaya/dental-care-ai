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

  // Acceso del paciente con su link: la transacción solo ve la fila de
  // share_link cuyo hash coincide (política share_link_access). Quien la usa
  // fija después app.clinic_id con setClinic para leer el resto.
  runForShareToken<T>(tokenHash: string, work: (tx: ClinicTx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.share_token_hash', ${tokenHash}, true)`;
      return work(tx);
    });
  }

  // Webhook de pago ya verificado: la transacción solo ve el pago con esa
  // referencia del proveedor (política payment_access).
  runForPaymentRef<T>(ref: string, work: (tx: ClinicTx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.payment_ref', ${ref}, true)`;
      return work(tx);
    });
  }

  static async setClinic(tx: ClinicTx, clinicId: string): Promise<void> {
    await tx.$executeRaw`SELECT set_config('app.clinic_id', ${clinicId}, true)`;
  }

  run<T>(scope: ClinicScope, work: (tx: ClinicTx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.clinic_id', ${scope.clinicId}, true)`;
      return work(tx);
    });
  }
}
