import { Body, Controller, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import {
  recordFindingsSchema,
  updatePricesSchema,
  type Chart,
  type PriceList,
  type Quote,
  type Visit,
} from '@dental/shared';
import { z } from 'zod';
import { Roles, Session, type SessionContext } from '../common/session.js';
import { parseInput } from '../common/validation.js';
import { ChartService } from './chart.service.js';
import { PricesService } from './prices.service.js';

const idSchema = z.uuid();

// Un id mal formado responde igual que uno ajeno: 404 (OWASP API1).
function patientId(raw: string): string {
  if (!idSchema.safeParse(raw).success) throw new NotFoundException();
  return raw;
}

@Controller()
export class ClinicalController {
  constructor(
    private readonly charts: ChartService,
    private readonly prices: PricesService,
  ) {}

  @Get('patients/:id/chart')
  chart(@Session() session: SessionContext, @Param('id') id: string): Promise<Chart> {
    return this.charts.chart(session, patientId(id));
  }

  @Post('patients/:id/visits')
  createVisit(@Session() session: SessionContext, @Param('id') id: string): Promise<Visit> {
    return this.charts.createVisit(session, patientId(id));
  }

  // Dueño, dentista y asistente registran hallazgos; la asistente anota lo que
  // la dentista dicta.
  @Post('patients/:id/findings')
  record(@Session() session: SessionContext, @Param('id') id: string, @Body() body: unknown): Promise<Chart> {
    return this.charts.record(session, patientId(id), parseInput(recordFindingsSchema, body));
  }

  @Get('patients/:id/quote')
  quote(@Session() session: SessionContext, @Param('id') id: string): Promise<Quote> {
    return this.prices.quote(session, patientId(id));
  }

  @Get('prices')
  listPrices(@Session() session: SessionContext): Promise<PriceList> {
    return this.prices.list(session);
  }

  // Solo el dueño de la clínica cambia precios (OWASP API5).
  @Put('prices')
  @Roles('owner')
  updatePrices(@Session() session: SessionContext, @Body() body: unknown): Promise<PriceList> {
    return this.prices.update(session, parseInput(updatePricesSchema, body));
  }
}
