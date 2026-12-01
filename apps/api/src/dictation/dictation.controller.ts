import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  interpretRequestSchema,
  localeSchema,
  MAX_AUDIO_BYTES,
  noteDraftRequestSchema,
  saveNoteSchema,
  type ClinicalNote,
  type ClinicalNoteList,
  type DictationCapabilities,
  type Transcript,
} from '@dental/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { RateLimit } from '../common/rate-limit.js';
import { Roles, Session, type SessionContext } from '../common/session.js';
import { parseInput } from '../common/validation.js';
import { DictationService } from './dictation.service.js';
import { AUDIO_TYPES, SpeechService } from './speech.service.js';

const idSchema = z.uuid();
function uuid(raw: string): string {
  if (!idSchema.safeParse(raw).success) throw new NotFoundException();
  return raw;
}

// Manda eventos como líneas JSON (NDJSON) a medida que llegan. Si el navegador
// corta, se aborta la llamada al modelo para no pagar lo que nadie va a leer.
async function streamLines(response: Response, start: (signal: AbortSignal) => Promise<AsyncIterable<unknown>>) {
  const abort = new AbortController();
  response.on('close', () => abort.abort());
  // Lo que falla antes de empezar responde como cualquier error HTTP.
  const events = await start(abort.signal);
  response.status(200);
  response.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Accel-Buffering', 'no');
  response.flushHeaders();
  for await (const event of events) {
    if (abort.signal.aborted) break;
    response.write(`${JSON.stringify(event)}\n`);
  }
  response.end();
}

@Controller()
export class DictationController {
  constructor(
    private readonly dictation: DictationService,
    private readonly speech: SpeechService,
  ) {}

  @Get('dictation/capabilities')
  capabilities(): DictationCapabilities {
    return this.dictation.capabilities();
  }

  // Audio crudo (WebM u Ogg con Opus, hasta MAX_AUDIO_BYTES) a texto. El
  // texto vuelve a la web para que el doctor lo lea y lo corrija.
  @Post('dictation/transcribe')
  @RateLimit({ limit: 20, windowMs: 60_000, by: 'ip' })
  async transcribe(
    @Session() session: SessionContext,
    @Req() request: Request,
    @Query('locale') rawLocale: string,
  ): Promise<Transcript> {
    const type = (request.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
    const encoding = AUDIO_TYPES[type];
    const audio = request.body as unknown;
    if (!encoding || !Buffer.isBuffer(audio) || audio.length === 0) {
      throw new HttpException({ code: 'invalid_request' }, HttpStatus.BAD_REQUEST);
    }
    if (audio.length > MAX_AUDIO_BYTES)
      throw new HttpException({ code: 'payload_too_large' }, HttpStatus.PAYLOAD_TOO_LARGE);
    const locale = localeSchema.catch('es').parse(rawLocale);
    if (!this.speech.enabled) throw new HttpException({ code: 'service_unavailable' }, HttpStatus.SERVICE_UNAVAILABLE);
    // Speech-to-Text también cuesta: misma cuota por persona y por clínica.
    await this.dictation.spend(session, 'speech');
    return { transcript: await this.speech.transcribe(audio, encoding, locale) };
  }

  @Post('patients/:id/dictation')
  @RateLimit({ limit: 20, windowMs: 60_000, by: 'ip' })
  async interpret(
    @Session() session: SessionContext,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res() response: Response,
  ): Promise<void> {
    const patientId = uuid(id);
    const input = parseInput(interpretRequestSchema, body);
    await streamLines(response, (signal) => this.dictation.interpret(session, patientId, input.transcript, signal));
  }

  // La nota la firman el dueño y la dentista; la asistente no.
  @Post('patients/:id/notes/draft')
  @Roles('owner', 'dentist')
  @RateLimit({ limit: 20, windowMs: 60_000, by: 'ip' })
  async draftNote(
    @Session() session: SessionContext,
    @Param('id') id: string,
    @Body() body: unknown,
    @Query('locale') rawLocale: string,
    @Res() response: Response,
  ): Promise<void> {
    const patientId = uuid(id);
    const input = parseInput(noteDraftRequestSchema, body);
    const locale = localeSchema.catch('es').parse(rawLocale);
    await streamLines(response, (signal) =>
      this.dictation.draftNote(session, patientId, input.visitId, locale, signal),
    );
  }

  @Post('patients/:id/notes')
  @Roles('owner', 'dentist')
  saveNote(@Session() session: SessionContext, @Param('id') id: string, @Body() body: unknown): Promise<ClinicalNote> {
    return this.dictation.saveNote(session, uuid(id), parseInput(saveNoteSchema, body));
  }

  @Get('patients/:id/notes')
  listNotes(@Session() session: SessionContext, @Param('id') id: string): Promise<ClinicalNoteList> {
    return this.dictation.listNotes(session, uuid(id));
  }
}
