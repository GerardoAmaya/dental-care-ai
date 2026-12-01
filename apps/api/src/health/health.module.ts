import { Module } from '@nestjs/common';
import { DatabasePing } from './database-ping.service.js';
import { HealthController } from './health.controller.js';
import { WakeController } from './wake.controller.js';

@Module({ controllers: [HealthController, WakeController], providers: [DatabasePing] })
export class HealthModule {}
