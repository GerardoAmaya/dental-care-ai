import { Module } from '@nestjs/common';
import { ChartService } from '../clinical/chart.service.js';
import { ShareController } from './share.controller.js';
import { ShareService } from './share.service.js';

@Module({ controllers: [ShareController], providers: [ShareService, ChartService] })
export class ShareModule {}
