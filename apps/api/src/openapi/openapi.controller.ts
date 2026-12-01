import { Controller, Get, Inject } from '@nestjs/common';
import { Public } from '../common/session.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { buildOpenApi } from './registry.js';

@Controller()
export class OpenApiController {
  private spec: unknown = null;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  // Pública: describe la API, no datos. Se arma una vez por proceso.
  @Get('openapi.json')
  @Public()
  openapi(): unknown {
    this.spec ??= buildOpenApi(this.config.version);
    return this.spec;
  }
}
