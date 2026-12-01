import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthModule } from './auth/auth.module.js';
import { ClinicalModule } from './clinical/clinical.module.js';
import { DictationModule } from './dictation/dictation.module.js';
import { InsightsModule } from './insights/insights.module.js';
import { OpenApiModule } from './openapi/openapi.module.js';
import { PlanModule } from './plan/plan.module.js';
import { ShareModule } from './share/share.module.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { RateLimitGuard } from './common/rate-limit.js';
import { RequestGuard } from './common/request.guard.js';
import { ConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { PatientsModule } from './patients/patients.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

// Módulo raíz. Filtros y guards globales se registran aquí (no en main.ts)
// para que las pruebas de API los tengan igual que producción. Los guards
// corren en orden: primero el límite de peticiones (barato), luego origen,
// sesión y rol.
@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    AuthModule,
    HealthModule,
    PatientsModule,
    ClinicalModule,
    ShareModule,
    DictationModule,
    PlanModule,
    InsightsModule,
    OpenApiModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: RequestGuard },
  ],
})
export class AppModule {}
