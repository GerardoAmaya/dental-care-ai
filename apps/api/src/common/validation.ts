import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

// Valida una entrada con el esquema compartido. El error lleva la ruta del
// campo y el mensaje de Zod, nunca el valor recibido.
export function parseInput<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new BadRequestException({
      code: 'invalid_request',
      issues: result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
  }
  return result.data;
}
