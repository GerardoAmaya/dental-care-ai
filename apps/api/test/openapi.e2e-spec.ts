import { RequestMethod, type INestApplication } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer } from '@nestjs/core';
import request from 'supertest';
import { ROUTES } from '../src/openapi/registry.js';
import { createTestApp } from './support/app.js';

// Rutas declaradas en los controladores (metadatos de Nest), como
// "método /ruta" sin el prefijo /v1.
function declaredRoutes(app: INestApplication): Set<string> {
  const routes = new Set<string>();
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as (new (...args: never[]) => unknown) | null;
      if (!controller) continue;
      const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
      const prototype = controller.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (typeof handler !== 'function') continue;
        const path = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (path === undefined || method === undefined) continue;
        const full = `/${[base, path].filter((part) => part && part !== '/').join('/')}`.replace(/\/+/g, '/');
        routes.add(`${RequestMethod[method]!.toLowerCase()} ${full}`);
      }
    }
  }
  return routes;
}

// Inventario de la API (OWASP API9): las rutas que la app atiende y las que
// documenta OpenAPI son las mismas. Una ruta nueva sin documentar, o una
// documentada que ya no existe, rompe esta prueba.
describe('inventario de la API', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('cada ruta de la app está en el registro y viceversa', () => {
    const served = declaredRoutes(app);
    const documented = new Set(ROUTES.map((route) => `${route.method} ${route.path}`));
    expect([...served].filter((route) => !documented.has(route)).sort()).toEqual([]);
    expect([...documented].filter((route) => !served.has(route)).sort()).toEqual([]);
  });

  it('publica la especificación OpenAPI 3.1 con las rutas, el acceso y los roles', async () => {
    const response = await request(app.getHttpServer()).get('/v1/openapi.json').expect(200);
    const spec = response.body as {
      openapi: string;
      paths: Record<string, Record<string, { security: unknown[]; 'x-roles'?: string[]; requestBody?: unknown }>>;
    };
    expect(spec.openapi).toBe('3.1.0');
    expect(Object.keys(spec.paths)).toContain('/v1/patients/{id}/plan/stages');
    const prices = spec.paths['/v1/prices']!.put!;
    expect(prices.security).toEqual([{ session: [] }]);
    expect(prices['x-roles']).toEqual(['owner']);
    expect(prices.requestBody).toBeDefined();
    expect(spec.paths['/v1/public/plan']!.get!.security).toEqual([{ patientLink: [] }]);
  });
});
