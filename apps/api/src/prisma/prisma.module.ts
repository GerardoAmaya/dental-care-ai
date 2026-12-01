import { Global, Module } from '@nestjs/common';
import { RateLimitStore } from '../common/rate-limit-store.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  // El almacén del límite de peticiones también es global: lo usan el guard y
  // las cuotas de IA.
  providers: [PrismaService, RateLimitStore],
  exports: [PrismaService, RateLimitStore],
})
export class PrismaModule {}
