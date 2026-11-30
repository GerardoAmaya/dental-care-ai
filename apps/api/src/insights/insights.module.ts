import { Module } from '@nestjs/common';
import { ClinicalModule } from '../clinical/clinical.module.js';
import { InsightsController } from './insights.controller.js';
import { InsightsService } from './insights.service.js';

@Module({ imports: [ClinicalModule], controllers: [InsightsController], providers: [InsightsService] })
export class InsightsModule {}
