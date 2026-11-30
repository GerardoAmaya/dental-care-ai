import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@dental/shared';
import type { Request } from 'express';
import { TokenService } from '../auth/token.service.js';
import { APP_CONFIG, type AppConfig } from '../config/config.module.js';
import { ACCESS_COOKIE, readCookie } from './cookies.js';
import { IS_PUBLIC, ROLES_KEY, type RequestWithSession } from './session.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Guard global de cada petición:
// 1. Las peticiones que cambian datos solo se aceptan desde la web (Origin y
//    Sec-Fetch-Site). Junto con SameSite=Strict, frena el CSRF.
// 2. Toda ruta exige sesión salvo las marcadas con @Public().
// 3. Si la ruta declara @Roles(), el rol de la sesión debe estar en la lista.
@Injectable()
export class RequestGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & RequestWithSession>();

    if (!SAFE_METHODS.has(request.method)) {
      const origin = request.headers.origin;
      if (origin && !this.config.webOrigins.includes(origin)) throw new ForbiddenException();
      if (request.headers['sec-fetch-site'] === 'cross-site') throw new ForbiddenException();
    }

    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const header = request.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : readCookie(request.headers.cookie, ACCESS_COOKIE);
    if (!token) throw new UnauthorizedException();
    const session = await this.tokens.verifyAccess(token);
    if (!session) throw new UnauthorizedException();
    request.session = session;

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    if (roles && !roles.includes(session.role)) throw new ForbiddenException();
    return true;
  }
}
