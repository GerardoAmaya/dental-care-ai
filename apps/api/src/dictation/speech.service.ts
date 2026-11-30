import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Locale } from '@dental/shared';
import { GoogleAuth } from 'google-auth-library';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';

export type AudioEncoding = 'WEBM_OPUS' | 'OGG_OPUS';

// Formatos que manda MediaRecorder (Chrome y Edge: WebM; Firefox: Ogg). Los
// dos llevan Opus a 48 kHz, que Speech-to-Text lee sin convertir.
export const AUDIO_TYPES: Record<string, AudioEncoding> = {
  'audio/webm': 'WEBM_OPUS',
  'audio/ogg': 'OGG_OPUS',
};

const LANGUAGE: Record<Locale, string> = { es: 'es-US', en: 'en-US' };

// Palabras del dominio que el reconocedor debe preferir.
const PHRASES = [
  'caries',
  'oclusal',
  'mesial',
  'distal',
  'vestibular',
  'lingual',
  'palatino',
  'resina',
  'sellante',
  'endodoncia',
  'corona',
  'extracción',
  'implante',
  'ausente',
  'mesio-oclusal',
  'disto-oclusal',
];

const RECOGNIZE_URL = 'https://speech.googleapis.com/v1/speech:recognize';

// Voz a texto con Google Speech-to-Text (60 minutos gratis al mes). En Cloud
// Run se autentica con la cuenta de servicio (sin llaves en el código). El
// audio no se guarda: se transcribe y se descarta.
@Injectable()
export class SpeechService {
  private readonly logger = new Logger('SpeechService');
  private readonly auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get enabled(): boolean {
    return this.config.ai.speech === 'google';
  }

  async transcribe(audio: Buffer, encoding: AudioEncoding, locale: Locale): Promise<string> {
    if (!this.enabled) throw new ServiceUnavailableException({ code: 'service_unavailable' });
    try {
      const client = await this.auth.getClient();
      const response = await client.request<{ results?: { alternatives?: { transcript?: string }[] }[] }>({
        url: RECOGNIZE_URL,
        method: 'POST',
        timeout: 30_000,
        data: {
          config: {
            encoding,
            sampleRateHertz: 48_000,
            languageCode: LANGUAGE[locale],
            enableAutomaticPunctuation: true,
            speechContexts: [{ phrases: PHRASES, boost: 10 }],
          },
          audio: { content: audio.toString('base64') },
        },
      });
      return (response.data.results ?? [])
        .map((result) => result.alternatives?.[0]?.transcript?.trim() ?? '')
        .filter(Boolean)
        .join(' ');
    } catch (error) {
      // Nunca el audio ni el texto: solo que falló.
      this.logger.warn(`Speech-to-Text falló (${error instanceof Error ? error.name : 'unknown'})`);
      throw new ServiceUnavailableException({ code: 'service_unavailable' });
    }
  }
}
