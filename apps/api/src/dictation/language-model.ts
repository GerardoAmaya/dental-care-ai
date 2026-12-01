import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { Logger } from '@nestjs/common';
import { modelOutputSchema } from './model-output.js';

export type AiErrorCode = 'ai_failed' | 'ai_refused';

export class AiError extends Error {
  constructor(readonly code: AiErrorCode) {
    super(code);
  }
}

export interface ModelRequest {
  system: string;
  message: string;
  signal: AbortSignal;
  // Radiografía (fase 7): va antes del texto, como recomienda la API.
  image?: { data: string; mediaType: 'image/png' | 'image/jpeg' };
  // Esfuerzo; por defecto bajo (extracción contra un catálogo cerrado).
  effort?: 'low' | 'medium' | 'high';
}

// Lo que el dictado necesita de un modelo: texto que llega por partes. Para
// interpretar, ese texto es el JSON de modelOutputSchema.
export interface LanguageModel {
  interpret(request: ModelRequest): AsyncIterable<string>;
  draftNote(request: ModelRequest): AsyncIterable<string>;
  // Radiografía a hallazgos: el mismo JSON que interpret.
  inspect(request: ModelRequest): AsyncIterable<string>;
}

export const LANGUAGE_MODEL = Symbol('LANGUAGE_MODEL');

// Claude con salida estructurada y streaming (docs/adr/0009 y 0015). Esfuerzo
// bajo: es extracción contra un catálogo cerrado y el doctor espera en el
// sillón. Si el modelo declina, el servidor reintenta con el modelo de
// respaldo que elige la API (fallbacks "default").
export class ClaudeModel implements LanguageModel {
  private readonly client: Anthropic;
  private readonly logger = new Logger('ClaudeModel');

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    this.client = new Anthropic({ apiKey, maxRetries: 2, timeout: 60_000 });
  }

  interpret(request: ModelRequest): AsyncIterable<string> {
    return this.stream(request, true);
  }

  draftNote(request: ModelRequest): AsyncIterable<string> {
    return this.stream(request, false);
  }

  inspect(request: ModelRequest): AsyncIterable<string> {
    return this.stream(request, true);
  }

  private async *stream(
    { system, message, signal, image, effort = 'low' }: ModelRequest,
    structured: boolean,
  ): AsyncGenerator<string> {
    try {
      const stream = this.client.beta.messages.stream(
        {
          model: this.model,
          max_tokens: 16_000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: structured ? { effort, format: betaZodOutputFormat(modelOutputSchema) } : { effort },
          system,
          messages: [
            {
              role: 'user',
              content: image
                ? [
                    { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } },
                    { type: 'text', text: message },
                  ]
                : message,
            },
          ],
        },
        { signal },
      );
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield event.delta.text;
      }
      const final = await stream.finalMessage();
      if (final.stop_reason === 'refusal') throw new AiError('ai_refused');
      if (final.stop_reason === 'max_tokens') throw new AiError('ai_failed');
    } catch (error) {
      if (error instanceof AiError) throw error;
      if (signal.aborted) throw new AiError('ai_failed');
      // Solo la clase y el estado: nunca el dictado ni la respuesta.
      const status = error instanceof Anthropic.APIError ? error.status : undefined;
      this.logger.warn(
        `Claude falló (${error instanceof Error ? error.name : 'unknown'}${status ? ` ${status}` : ''})`,
      );
      throw new AiError('ai_failed');
    }
  }
}
