import { randomInt } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  MAX_RADIOGRAPH_BYTES,
  type AnalyzeRadiograph,
  type Locale,
  type RadiographResult,
  type RadiographSample,
} from '@dental/shared';
import { ChartService } from '../clinical/chart.service.js';
import { ClinicDb } from '../common/clinic-db.service.js';
import type { SessionContext } from '../common/session.js';
import { DictationService } from '../dictation/dictation.service.js';
import { AiError, LANGUAGE_MODEL, type LanguageModel } from '../dictation/language-model.js';
import { finalProposals, modelOutputSchema } from '../dictation/model-output.js';
import { INSPECT_SYSTEM, inspectMessage, scoreCaries } from './analysis.js';
import { syntheticRadiograph } from './synthetic.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
// Dimensiones máximas de un PNG (se leen de la cabecera, sin decodificar).
const MAX_SIDE = 6000;

function badRequest(): HttpException {
  return new HttpException({ code: 'invalid_request' }, HttpStatus.BAD_REQUEST);
}

// Imagen válida: PNG o JPEG por sus bytes, dentro del tope, y si es PNG con
// dimensiones razonables. Devuelve el tipo para la API del modelo.
export function imageType(bytes: Buffer): 'image/png' | 'image/jpeg' | null {
  if (bytes.length === 0 || bytes.length > MAX_RADIOGRAPH_BYTES) return null;
  if (bytes.subarray(0, 3).equals(JPEG)) return 'image/jpeg';
  if (!bytes.subarray(0, 8).equals(PNG) || bytes.length < 33 || bytes.toString('latin1', 12, 16) !== 'IHDR')
    return null;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE ? 'image/png' : null;
}

// Radiografía con IA (fase 7, docs/adr/0018). La imagen no se guarda: se
// analiza y se descarta. Nada de lo que propone el modelo se registra sin que
// el doctor lo confirme.
@Injectable()
export class RadiographService {
  constructor(
    private readonly clinicDb: ClinicDb,
    private readonly charts: ChartService,
    private readonly dictation: DictationService,
    @Inject(LANGUAGE_MODEL) private readonly model: LanguageModel | null,
  ) {}

  // Panorámica sintética del odontograma del paciente, con caries ocultas.
  async sample(session: SessionContext, patientId: string): Promise<RadiographSample> {
    const chart = await this.charts.chart(session, patientId);
    const { png, hidden } = syntheticRadiograph(chart.findings, randomInt(1, 2 ** 31), 'hard');
    return { image: `data:image/png;base64,${png.toString('base64')}`, hidden };
  }

  async analyze(
    session: SessionContext,
    patientId: string,
    input: AnalyzeRadiograph,
    locale: Locale,
    signal: AbortSignal,
  ): Promise<RadiographResult> {
    if (!this.model) throw new HttpException({ code: 'service_unavailable' }, HttpStatus.SERVICE_UNAVAILABLE);
    const comma = input.image.indexOf(',');
    const bytes = Buffer.from(input.image.slice(comma + 1), 'base64');
    const mediaType = imageType(bytes);
    if (!mediaType) throw badRequest();
    const chart = await this.charts.chart(session, patientId);
    await this.dictation.spend(session, 'ai');
    await this.clinicDb.run(session, (tx) =>
      tx.auditLog.create({
        data: {
          clinicId: session.clinicId,
          actorId: session.userId,
          action: 'radiograph.analyze',
          entityType: 'patient',
          entityId: patientId,
        },
      }),
    );
    let text = '';
    try {
      for await (const chunk of this.model.inspect({
        system: INSPECT_SYSTEM,
        message: inspectMessage(chart.findings, locale),
        image: { data: bytes.toString('base64'), mediaType },
        // Medido en el banco de pruebas: medio encuentra 92 % y bajo 79 %.
        effort: 'medium',
        signal,
      })) {
        text += chunk;
      }
    } catch (error) {
      const code = error instanceof AiError ? error.code : 'ai_failed';
      throw new HttpException(
        { code: code === 'ai_refused' ? 'invalid_request' : 'service_unavailable' },
        code === 'ai_refused' ? HttpStatus.UNPROCESSABLE_ENTITY : HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const output = modelOutputSchema.safeParse(JSON.parse(text));
    if (!output.success) throw new HttpException({ code: 'service_unavailable' }, HttpStatus.SERVICE_UNAVAILABLE);
    const { proposals, unrecognized } = finalProposals(output.data, chart.findings);
    return {
      proposals,
      unrecognized,
      score: input.hidden ? scoreCaries(input.hidden, proposals, chart.findings) : null,
    };
  }
}
