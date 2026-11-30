import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import type { Dashboard, Timeline } from '@dental/shared';
import { z } from 'zod';
import { Roles, Session, type SessionContext } from '../common/session.js';
import { InsightsService } from './insights.service.js';

const idSchema = z.uuid();

@Controller()
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}

  @Get('patients/:id/timeline')
  timeline(@Session() session: SessionContext, @Param('id') id: string): Promise<Timeline> {
    if (!idSchema.safeParse(id).success) throw new NotFoundException();
    return this.insights.timeline(session, id);
  }

  // Dinero y aceptación de la clínica: dueño y dentista, no la asistente.
  @Get('clinic/dashboard')
  @Roles('owner', 'dentist')
  dashboard(@Session() session: SessionContext): Promise<Dashboard> {
    return this.insights.dashboard(session);
  }
}
