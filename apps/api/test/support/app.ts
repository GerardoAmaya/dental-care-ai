import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp, initApp } from '../../src/app.setup.js';
import { APP_CONFIG } from '../../src/config/config.module.js';
import { parseEnv } from '../../src/config/env.js';
import { TEST_JWT_SECRET, TEST_USER_PASSWORD, testUrls } from './test-database.js';

export const PASSWORD = TEST_USER_PASSWORD;
export const WEB_ORIGIN = 'http://localhost:3000';

// La app completa, con la misma configuración HTTP que producción, contra
// dental_test y conectada como dental_app.
export async function createTestApp(extraEnv: Record<string, string> = {}): Promise<INestApplication> {
  const config = parseEnv({
    ...extraEnv,
    NODE_ENV: 'test',
    DATABASE_URL: testUrls().app,
    JWT_SECRET: TEST_JWT_SECRET,
    WEB_ORIGIN,
    APP_VERSION: 'test',
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();
  // TEST_LOGS=1 muestra los errores de la app al depurar una prueba.
  const app = moduleRef.createNestApplication({ logger: process.env.TEST_LOGS ? ['error', 'warn'] : false });
  configureApp(app, config);
  await initApp(app);
  return app;
}

// Cookies de una respuesta como cabecera Cookie para la siguiente petición.
export function cookiesFrom(response: request.Response): Record<string, string> {
  const raw = response.headers['set-cookie'] as unknown as string[] | undefined;
  const jar: Record<string, string> = {};
  for (const line of raw ?? []) {
    const [pair] = line.split(';');
    const index = pair!.indexOf('=');
    jar[pair!.slice(0, index)] = pair!.slice(index + 1);
  }
  return jar;
}

export function cookieHeader(jar: Record<string, string>, ...names: string[]): string {
  return names
    .filter((name) => jar[name])
    .map((name) => `${name}=${jar[name]}`)
    .join('; ');
}

export async function login(
  app: INestApplication,
  email: string,
  password = PASSWORD,
): Promise<Record<string, string>> {
  const response = await request(app.getHttpServer()).post('/v1/auth/login').send({ email, password }).expect(200);
  return cookiesFrom(response);
}
