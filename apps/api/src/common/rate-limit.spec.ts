import { HttpException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { parseEnv } from '../config/env.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { MAX_KEYS, RateLimitGuard, type RateLimitOptions } from './rate-limit.js';
import { RateLimitStore } from './rate-limit-store.js';

const config = parseEnv({ JWT_SECRET: 'x'.repeat(32) });

function guardWith(options: RateLimitOptions) {
  const reflector = { get: () => options } as unknown as Reflector;
  return new RateLimitGuard(reflector, config, new RateLimitStore({} as PrismaService, config));
}

function context(ip: string, email?: string): ExecutionContext {
  const request = {
    ip,
    headers: {},
    body: email ? { email } : {},
    route: { path: '/v1/auth/login' },
    path: '/v1/auth/login',
  };
  const response = { setHeader: () => undefined };
  return {
    getHandler: () => undefined,
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ExecutionContext;
}

describe('RateLimitGuard', () => {
  it('bloquea al pasar el límite por IP y correo', async () => {
    const guard = guardWith({ limit: 2, windowMs: 60_000, by: 'ip+email' });
    await guard.canActivate(context('1.1.1.1', 'a@b.co'));
    await guard.canActivate(context('1.1.1.1', 'a@b.co'));
    await expect(guard.canActivate(context('1.1.1.1', 'a@b.co'))).rejects.toThrow(HttpException);
    // Otro correo desde la misma IP sigue pudiendo.
    expect(await guard.canActivate(context('1.1.1.1', 'c@d.co'))).toBe(true);
  });

  it('cambiar de correo no evade el tope por IP', async () => {
    const guard = guardWith({ limit: 5, windowMs: 60_000, by: 'ip+email', perIpLimit: 3 });
    for (let i = 0; i < 3; i++) await guard.canActivate(context('2.2.2.2', `u${i}@x.co`));
    await expect(guard.canActivate(context('2.2.2.2', 'u99@x.co'))).rejects.toThrow(HttpException);
    expect(await guard.canActivate(context('3.3.3.3', 'u99@x.co'))).toBe(true);
  });

  it('con el mapa lleno descarta las llaves más viejas en vez de bloquear a todos', async () => {
    const guard = guardWith({ limit: 5, windowMs: 60_000, by: 'ip' });
    for (let i = 0; i < MAX_KEYS; i++) await guard.canActivate(context(`10.0.${Math.floor(i / 256)}.${i % 256}`));
    expect(guard.size).toBe(MAX_KEYS);
    expect(await guard.canActivate(context('203.0.113.7'))).toBe(true);
    expect(guard.size).toBe(MAX_KEYS);
  });
});
