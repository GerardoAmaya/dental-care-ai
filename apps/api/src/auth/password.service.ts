import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

// Contraseñas con argon2id (parámetros por defecto de @node-rs/argon2:
// 19 MiB, 2 iteraciones, recomendación mínima de OWASP).
@Injectable()
export class PasswordService {
  // Hash de una contraseña que nadie tiene. Cuando el correo no existe se
  // verifica contra él, para que la respuesta tarde lo mismo y no delate qué
  // correos están registrados.
  private dummy: Promise<string> | null = null;

  hash(password: string): Promise<string> {
    return hash(password);
  }

  async verify(storedHash: string | undefined, password: string): Promise<boolean> {
    this.dummy ??= hash(`no-user-${Math.random()}`);
    const target = storedHash ?? (await this.dummy);
    try {
      const ok = await verify(target, password);
      return ok && storedHash !== undefined;
    } catch {
      return false;
    }
  }
}
