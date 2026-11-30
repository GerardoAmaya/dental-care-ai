import { Injectable } from '@nestjs/common';
import { buildQuote, priceListSchema, type PriceList, type Quote, type UpdatePrices } from '@dental/shared';
import { ClinicDb, type ClinicTx } from '../common/clinic-db.service.js';
import type { SessionContext } from '../common/session.js';
import { ChartService } from './chart.service.js';

// Lista de precios de la clínica y presupuesto de un paciente. El dinero va
// en centavos enteros de punta a punta (docs/adr/0013).
@Injectable()
export class PricesService {
  constructor(
    private readonly clinicDb: ClinicDb,
    private readonly charts: ChartService,
  ) {}

  list(session: SessionContext): Promise<PriceList> {
    return this.clinicDb.run(session, (tx) => this.read(tx, session));
  }

  update(session: SessionContext, input: UpdatePrices): Promise<PriceList> {
    return this.clinicDb.run(session, async (tx) => {
      for (const item of input.items) {
        await tx.price.upsert({
          where: { clinicId_treatment: { clinicId: session.clinicId, treatment: item.treatment } },
          create: { clinicId: session.clinicId, treatment: item.treatment, priceCents: item.priceCents },
          update: { priceCents: item.priceCents, updatedAt: new Date() },
        });
      }
      await tx.auditLog.create({
        data: {
          clinicId: session.clinicId,
          actorId: session.userId,
          action: 'prices.update',
          entityType: 'clinic',
          entityId: session.clinicId,
        },
      });
      return this.read(tx, session);
    });
  }

  quote(session: SessionContext, patientId: string): Promise<Quote> {
    return this.clinicDb.run(session, async (tx) => {
      await this.charts.requirePatient(tx, session, patientId);
      const [findings, prices] = await Promise.all([
        this.charts.findings(tx, session, patientId),
        this.read(tx, session),
      ]);
      return buildQuote(findings, prices.items);
    });
  }

  listIn(tx: ClinicTx, session: SessionContext): Promise<PriceList> {
    return this.read(tx, session);
  }

  private async read(tx: ClinicTx, session: SessionContext): Promise<PriceList> {
    const rows = await tx.price.findMany({ where: { clinicId: session.clinicId }, orderBy: { treatment: 'asc' } });
    return priceListSchema.parse({
      currency: 'USD',
      items: rows.map((row) => ({ treatment: row.treatment, priceCents: row.priceCents })),
    });
  }
}
