import { Module } from '@nestjs/common';
import { ClinicalModule } from '../clinical/clinical.module.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { DictationController } from './dictation.controller.js';
import { RadiographController } from '../radiograph/radiograph.controller.js';
import { RadiographService } from '../radiograph/radiograph.service.js';
import { DictationService } from './dictation.service.js';
import { FakeModel } from './fake-model.js';
import { ClaudeModel, LANGUAGE_MODEL, type LanguageModel } from './language-model.js';
import { SpeechService } from './speech.service.js';

@Module({
  imports: [ClinicalModule],
  controllers: [DictationController, RadiographController],
  providers: [
    DictationService,
    RadiographService,
    SpeechService,
    {
      provide: LANGUAGE_MODEL,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): LanguageModel | null => {
        if (config.ai.provider === 'anthropic' && config.ai.apiKey)
          return new ClaudeModel(config.ai.apiKey, config.ai.model);
        if (config.ai.provider === 'fake') return new FakeModel();
        return null;
      },
    },
  ],
})
export class DictationModule {}
