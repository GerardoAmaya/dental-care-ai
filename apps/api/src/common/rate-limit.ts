import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';

// Límite de peticiones por ruta, en memoria (OWASP API4). Por instancia: con
// varias instancias de Cloud Run el límite real es N veces este. Suficiente
// para una demo; un almacén compartido es una decisión pendiente (SECURITY.md).
export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  // ip: por IP. ip+email: por IP y correo del cuerpo (login), para que una
  // oficina detrás de una IP no se bloquee entera por un usuario.
  by: 'ip' | 'ip+email';
}

export const RATE_LIMIT_KEY = Symbol('rateLimit');
export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT_KEY, options);

// Tope de llaves en memoria: IPs o correos inventados no pueden agotarla.
const MAX_KEYS = 10_000;

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.get<RateLimitOptions | undefined>(RATE_LIMIT_KEY, context.getHandler());
    if (!options) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const now = Date.now();
    const email =
      options.by === 'ip+email'
        ? String((request.body as { email?: unknown } | undefined)?.email ?? '')
            .trim()
            .toLowerCase()
            .slice(0, 254)
        : '';
    const key = `${request.route?.path ?? request.path}|${request.ip ?? 'unknown'}|${email}`;

    if (this.hits.size >= MAX_KEYS) this.sweep(now);
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      if (this.hits.size >= MAX_KEYS) throw new HttpException({ code: 'rate_limited' }, HttpStatus.TOO_MANY_REQUESTS);
      this.hits.set(key, { count: 1, resetAt: now + options.windowMs });
      return true;
    }
    entry.count += 1;
    if (entry.count > options.limit) {
      context
        .switchToHttp()
        .getResponse<Response>()
        .setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      throw new HttpException({ code: 'rate_limited' }, HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }

  private sweep(now: number): void {
    for (const [key, entry] of this.hits) if (entry.resetAt <= now) this.hits.delete(key);
  }
}
