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

// Límite de peticiones por ruta, en memoria (OWASP API4). Por instancia: con
// varias instancias de Cloud Run el límite real es N veces este. Suficiente
// para una demo; un almacén compartido es una decisión pendiente (SECURITY.md).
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

// Tope de llaves en memoria. Al llenarse se descartan las más viejas: fallar
// cerrado aquí bloquearía el login de todos (pentest 2026-11-29).
export const MAX_KEYS = 10_000;

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.get<RateLimitOptions | undefined>(RATE_LIMIT_KEY, context.getHandler());
    if (!options) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const route = request.route?.path ?? request.path;
    const ip = clientIp(request, this.config.auth.proxySharedSecret);
    const scale = this.config.rateLimitScale;

    if (options.by === 'ip+email' && options.perIpLimit) {
      this.hit(`${route}|${ip}|*`, options.perIpLimit * scale, options.windowMs, response);
    }
    const email =
      options.by === 'ip+email'
        ? String((request.body as { email?: unknown } | undefined)?.email ?? '')
            .trim()
            .toLowerCase()
            .slice(0, 254)
        : '';
    this.hit(`${route}|${ip}|${email}`, options.limit * scale, options.windowMs, response);
    return true;
  }

  private hit(key: string, limit: number, windowMs: number, response: Response): void {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      if (entry) this.hits.delete(key);
      this.makeRoom(now);
      this.hits.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }
    entry.count += 1;
    if (entry.count > limit) {
      response.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      throw new HttpException({ code: 'rate_limited' }, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  // Primero se quitan las vencidas; si no alcanza, las más viejas (un Map
  // recorre en orden de inserción).
  private makeRoom(now: number): void {
    if (this.hits.size < MAX_KEYS) return;
    for (const [key, entry] of this.hits) if (entry.resetAt <= now) this.hits.delete(key);
    for (const key of this.hits.keys()) {
      if (this.hits.size < MAX_KEYS) break;
      this.hits.delete(key);
    }
  }

  // Solo para pruebas.
  get size(): number {
    return this.hits.size;
  }
}
