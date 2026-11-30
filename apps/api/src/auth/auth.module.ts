import { Global, Module } from '@nestjs/common';
import { ClinicDb } from '../common/clinic-db.service.js';
import { AuthController } from './auth.controller.js';
import { AuthRepository } from './auth.repository.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';

// Global: el guard de cada petición (common/request.guard.ts) necesita
// TokenService, y los demás módulos, ClinicDb.
@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthRepository, PasswordService, TokenService, ClinicDb],
  exports: [TokenService, PasswordService, ClinicDb],
})
export class AuthModule {}
