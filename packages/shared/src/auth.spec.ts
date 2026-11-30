import { describe, expect, it } from 'vitest';
import { loginRequestSchema } from './auth.js';

describe('loginRequestSchema', () => {
  it('normaliza el correo a minúsculas y sin espacios', () => {
    expect(loginRequestSchema.parse({ email: '  Demo@DentalCare.TEST ', password: 'x' }).email).toBe(
      'demo@dentalcare.test',
    );
  });

  it('rechaza correos inválidos, contraseñas vacías y cuerpos enormes', () => {
    expect(loginRequestSchema.safeParse({ email: 'no-es-correo', password: 'x' }).success).toBe(false);
    expect(loginRequestSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
    expect(loginRequestSchema.safeParse({ email: 'a@b.co', password: 'x'.repeat(257) }).success).toBe(false);
  });
});
