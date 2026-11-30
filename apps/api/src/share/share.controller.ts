import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { verifyShareLinkSchema, type CreatedShareLink, type PatientView, type ShareLink } from '@dental/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { PATIENT_COOKIE, readCookie } from '../common/cookies.js';
import { RateLimit } from '../common/rate-limit.js';
import { Public, Roles, Session, type SessionContext } from '../common/session.js';
import { parseInput } from '../common/validation.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { PATIENT_VIEW_TTL_SECONDS, TokenService } from '../auth/token.service.js';
import { ShareService } from './share.service.js';

const idSchema = z.uuid();
function uuid(raw: string): string {
  if (!idSchema.safeParse(raw).success) throw new NotFoundException();
  return raw;
}

@Controller()
export class ShareController {
  constructor(
    private readonly shares: ShareService,
    private readonly tokens: TokenService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // Dueño y dentista mandan links; la asistente no (decide qué ve el paciente).
  @Post('patients/:id/share-links')
  @Roles('owner', 'dentist')
  create(@Session() session: SessionContext, @Param('id') id: string): Promise<CreatedShareLink> {
    return this.shares.create(session, uuid(id));
  }

  @Get('patients/:id/share-links')
  async list(@Session() session: SessionContext, @Param('id') id: string): Promise<{ items: ShareLink[] }> {
    return { items: await this.shares.list(session, uuid(id)) };
  }

  @Post('share-links/:id/revoke')
  @Roles('owner', 'dentist')
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(@Session() session: SessionContext, @Param('id') id: string): Promise<void> {
    return this.shares.revoke(session, uuid(id));
  }

  // Sin sesión de clínica: el paciente prueba que es él con su fecha de
  // nacimiento. Límite por IP además del bloqueo por link.
  @Post('public/links/verify')
  @Public()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ limit: 10, windowMs: 60_000, by: 'ip' })
  async verify(@Body() body: unknown, @Res({ passthrough: true }) response: Response): Promise<PatientView> {
    const input = parseInput(verifyShareLinkSchema, body);
    const outcome = await this.shares.verify(input.token, input.birthDate);
    switch (outcome.kind) {
      case 'not_found':
        throw new NotFoundException();
      case 'gone':
        throw new HttpException({ code: 'gone' }, HttpStatus.GONE);
      case 'locked':
        response.setHeader('Retry-After', String(outcome.retryAfterSeconds));
        throw new HttpException({ code: 'rate_limited' }, HttpStatus.TOO_MANY_REQUESTS);
      case 'wrong_birth_date':
        throw new UnauthorizedException();
      case 'ok': {
        const token = await this.tokens.signPatientView(outcome.claims);
        response.cookie(PATIENT_COOKIE, token, {
          httpOnly: true,
          secure: this.config.auth.cookieSecure,
          sameSite: 'strict',
          path: this.config.auth.patientCookiePath,
          maxAge: PATIENT_VIEW_TTL_SECONDS * 1000,
        });
        response.setHeader('Cache-Control', 'no-store');
        return this.shares.view(outcome.claims);
      }
    }
  }

  @Get('public/view')
  @Public()
  async view(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<PatientView> {
    const token = readCookie(request.headers.cookie, PATIENT_COOKIE);
    const claims = token ? await this.tokens.verifyPatientView(token) : null;
    if (!claims) throw new UnauthorizedException();
    response.setHeader('Cache-Control', 'no-store');
    return this.shares.view(claims);
  }
}
