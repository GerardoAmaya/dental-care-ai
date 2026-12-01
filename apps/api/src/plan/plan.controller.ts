import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  checkoutRequestSchema,
  createStageSchema,
  signConsentSchema,
  type Checkout,
  type PatientPlan,
  type TreatmentPlan,
} from '@dental/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { TokenService, type PatientViewClaims } from '../auth/token.service.js';
import { clientIp } from '../common/client-ip.js';
import { PATIENT_COOKIE, readCookie } from '../common/cookies.js';
import { RateLimit } from '../common/rate-limit.js';
import { Public, Roles, Session, type SessionContext } from '../common/session.js';
import { parseInput } from '../common/validation.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { PlanService } from './plan.service.js';

const idSchema = z.uuid();
function uuid(raw: string): string {
  if (!idSchema.safeParse(raw).success) throw new NotFoundException();
  return raw;
}

function sendPdf(response: Response, pdf: Buffer, name: string): void {
  response.setHeader('Content-Type', 'application/pdf');
  response.setHeader('Content-Disposition', `inline; filename="${name}"`);
  response.setHeader('Cache-Control', 'no-store');
  response.end(pdf);
}

@Controller()
export class PlanController {
  constructor(
    private readonly plans: PlanService,
    private readonly tokens: TokenService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // --- Clínica -------------------------------------------------------------

  @Get('patients/:id/plan')
  plan(@Session() session: SessionContext, @Param('id') id: string): Promise<TreatmentPlan> {
    return this.plans.plan(session, uuid(id));
  }

  // Armar y retirar etapas: dueño y dentista (la asistente las ve).
  @Post('patients/:id/plan/stages')
  @Roles('owner', 'dentist')
  createStage(
    @Session() session: SessionContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<TreatmentPlan> {
    return this.plans.createStage(session, uuid(id), parseInput(createStageSchema, body));
  }

  @Post('plan-stages/:id/withdraw')
  @Roles('owner', 'dentist')
  @HttpCode(200)
  withdraw(@Session() session: SessionContext, @Param('id') id: string): Promise<TreatmentPlan> {
    return this.plans.withdraw(session, uuid(id));
  }

  @Get('plan-stages/:id/consent')
  async consent(@Session() session: SessionContext, @Param('id') id: string, @Res() response: Response): Promise<void> {
    sendPdf(response, await this.plans.consentPdf(session, uuid(id)), 'consentimiento.pdf');
  }

  // --- Paciente con su link (cookie dc_patient) -----------------------------

  @Get('public/plan')
  @Public()
  @RateLimit({ limit: 60, windowMs: 60_000, by: 'ip' })
  async patientPlan(
    @Req() request: Request,
    @Query('pago') returned: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PatientPlan> {
    response.setHeader('Cache-Control', 'no-store');
    return this.plans.patientPlan(await this.claims(request), returned === 'ok');
  }

  @Post('public/plan-stages/:id/consent')
  @Public()
  @HttpCode(200)
  @RateLimit({ limit: 10, windowMs: 60_000, by: 'ip' })
  async sign(@Req() request: Request, @Param('id') id: string, @Body() body: unknown): Promise<PatientPlan> {
    const claims = await this.claims(request);
    const ip = clientIp(request, this.config.auth.proxySharedSecret);
    return this.plans.sign(claims, uuid(id), parseInput(signConsentSchema, body), ip || null);
  }

  @Get('public/plan-stages/:id/consent')
  @Public()
  async patientConsent(@Req() request: Request, @Param('id') id: string, @Res() response: Response): Promise<void> {
    sendPdf(response, await this.plans.patientConsentPdf(await this.claims(request), uuid(id)), 'consentimiento.pdf');
  }

  @Post('public/plan-stages/:id/checkout')
  @Public()
  @HttpCode(200)
  @RateLimit({ limit: 10, windowMs: 60_000, by: 'ip' })
  async checkout(@Req() request: Request, @Param('id') id: string, @Body() body: unknown): Promise<Checkout> {
    return this.plans.checkout(await this.claims(request), uuid(id), parseInput(checkoutRequestSchema, body));
  }

  // --- Proveedor de pago ---------------------------------------------------

  // Abierta porque la llama Stripe, sin sesión: la firma del cuerpo crudo es la
  // autenticación (OWASP API10). Sin firma válida, 400.
  @Post('webhooks/stripe')
  @Public()
  @HttpCode(200)
  async stripe(@Req() request: Request): Promise<{ received: true }> {
    const raw = request.body as unknown;
    if (!Buffer.isBuffer(raw)) throw new NotFoundException();
    const signature = request.headers['stripe-signature'];
    await this.plans.webhook(raw, typeof signature === 'string' ? signature : undefined);
    return { received: true };
  }

  private async claims(request: Request): Promise<PatientViewClaims> {
    const token = readCookie(request.headers.cookie, PATIENT_COOKIE);
    const claims = token ? await this.tokens.verifyPatientView(token) : null;
    if (!claims) throw new UnauthorizedException();
    return claims;
  }
}
