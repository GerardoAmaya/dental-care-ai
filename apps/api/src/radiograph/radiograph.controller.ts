import { Body, Controller, HttpCode, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { analyzeRadiographSchema, localeSchema, type RadiographResult, type RadiographSample } from '@dental/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { RateLimit } from '../common/rate-limit.js';
import { Session, type SessionContext } from '../common/session.js';
import { parseInput } from '../common/validation.js';
import { RadiographService } from './radiograph.service.js';

const idSchema = z.uuid();
function uuid(raw: string): string {
  if (!idSchema.safeParse(raw).success) throw new NotFoundException();
  return raw;
}

@Controller()
export class RadiographController {
  constructor(private readonly radiographs: RadiographService) {}

  // Panorámica sintética para probar la lectura con IA en la demo.
  @Post('patients/:id/radiograph/sample')
  @HttpCode(200)
  @RateLimit({ limit: 20, windowMs: 60_000, by: 'ip' })
  sample(@Session() session: SessionContext, @Param('id') id: string): Promise<RadiographSample> {
    return this.radiographs.sample(session, uuid(id));
  }

  // Lectura con IA: propone, no registra. La imagen no se guarda.
  @Post('patients/:id/radiograph/analyze')
  @HttpCode(200)
  @RateLimit({ limit: 10, windowMs: 60_000, by: 'ip' })
  analyze(
    @Session() session: SessionContext,
    @Param('id') id: string,
    @Body() body: unknown,
    @Query('locale') rawLocale: string,
    @Req() request: Request,
  ): Promise<RadiographResult> {
    // El idioma de las descripciones que escribe la IA.
    const locale = localeSchema.catch('es').parse(rawLocale);
    const abort = new AbortController();
    request.on('close', () => abort.abort());
    return this.radiographs.analyze(session, uuid(id), parseInput(analyzeRadiographSchema, body), locale, abort.signal);
  }
}
