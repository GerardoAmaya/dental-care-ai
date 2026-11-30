import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@dental/shared';

// Sesión verificada que el guard de autenticación deja en la petición.
export interface SessionContext {
  userId: string;
  clinicId: string;
  role: Role;
}

export interface RequestWithSession {
  session?: SessionContext;
}

// Rutas abiertas. Todo lo demás exige sesión: denegar por defecto (OWASP API5).
export const IS_PUBLIC = Symbol('isPublic');
export const Public = () => SetMetadata(IS_PUBLIC, true);

// Roles permitidos en una ruta. Sin el decorador, cualquier rol con sesión.
export const ROLES_KEY = Symbol('roles');
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

// Sesión de la petición en un controlador. Solo en rutas protegidas: el guard
// garantiza que existe.
export const Session = createParamDecorator((_data: unknown, context: ExecutionContext): SessionContext => {
  const session = context.switchToHttp().getRequest<RequestWithSession>().session;
  if (!session) throw new Error('Session() en una ruta sin sesión');
  return session;
});
