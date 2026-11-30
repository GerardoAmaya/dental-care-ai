import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import type { PatientList, PatientSummary } from '@dental/shared';
import { z } from 'zod';
import { Session, type SessionContext } from '../common/session.js';
import { PatientsService } from './patients.service.js';

const idSchema = z.uuid();

@Controller('patients')
export class PatientsController {
  constructor(private readonly patients: PatientsService) {}

  @Get()
  list(@Session() session: SessionContext): Promise<PatientList> {
    return this.patients.list(session);
  }

  // Un id mal formado y uno de otra clínica responden igual: 404. Un 403
  // confirmaría que el expediente existe (OWASP API1).
  @Get(':id')
  async get(@Session() session: SessionContext, @Param('id') id: string): Promise<PatientSummary> {
    if (!idSchema.safeParse(id).success) throw new NotFoundException();
    const patient = await this.patients.get(session, id);
    if (!patient) throw new NotFoundException();
    return patient;
  }
}
