import { Module } from '@nestjs/common';
import { ChartService } from './chart.service.js';
import { ClinicalController } from './clinical.controller.js';
import { PricesService } from './prices.service.js';

@Module({
  controllers: [ClinicalController],
  providers: [ChartService, PricesService],
  exports: [ChartService, PricesService],
})
export class ClinicalModule {}
