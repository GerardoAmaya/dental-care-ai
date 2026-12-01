import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { clientIp } from './client-ip.js';
import { RateLimitStore } from './rate-limit-store.js';

// Límite de peticiones por ruta (OWASP API4). En producción se cuenta en
// PostgreSQL y lo comparten todas las instancias (rate-limit-store.ts); en
// pruebas y desarrollo, en memoria.
export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  // ip: por IP. ip+email: por IP y correo del cuerpo (login), para que una
  // oficina detrás de una IP no se bloquee entera por un usuario.
  by: 'ip' | 'ip+email';
  // Con ip+email, además un tope por IP sin importar el correo. Sin él, un
  // atacante que cambia de correo en cada intento no tiene límite: cada intento
  // cuesta un argon2 (19 MiB) y una llave nueva en memoria (pentest 2026-11-29).
  perIpLimit?: number;
}

export const RATE_LIMIT_KEY = Symbol('rateLimit');
export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT_KEY, options);

export { MAX_KEYS } from './rate-limit-store.js';

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly store: RateLimitStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.get<RateLimitOptions | undefined>(RATE_LIMIT_KEY, context.getHandler());
    if (!options) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const route = request.route?.path ?? request.path;
    const ip = clientIp(request, this.config.auth.proxySharedSecret);
    const scale = this.config.rateLimitScale;

    if (options.by === 'ip+email' && options.perIpLimit) {
      await this.hit(`${route}|${ip}|*`, options.perIpLimit * scale, options.windowMs, response);
    }
    const email =
      options.by === 'ip+email'
        ? String((request.body as { email?: unknown } | undefined)?.email ?? '')
            .trim()
            .toLowerCase()
            .slice(0, 254)
        : '';
    await this.hit(`${route}|${ip}|${email}`, options.limit * scale, options.windowMs, response);
    return true;
  }

  private async hit(key: string, limit: number, windowMs: number, response: Response): Promise<void> {
    const { count, resetAt } = await this.store.hit(key, windowMs);
    if (count > limit) {
      response.setHeader('Retry-After', String(Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))));
      throw new HttpException({ code: 'rate_limited' }, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  // Solo para pruebas: llaves en el contador de memoria.
  get size(): number {
    return this.store.memory.size;
  }
}
