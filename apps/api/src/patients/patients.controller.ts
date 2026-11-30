import { Body, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { createPatientSchema, type PatientList, type PatientSummary } from '@dental/shared';
import { parseInput } from '../common/validation.js';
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

  @Post()
  create(@Session() session: SessionContext, @Body() body: unknown): Promise<PatientSummary> {
    return this.patients.create(session, parseInput(createPatientSchema, body));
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
