import { existsSync } from 'node:fs';
import path from 'node:path';

// URLs de la base de pruebas: las mismas del .env (o de CI) con la base
// cambiada a dental_test. Nunca se corren pruebas contra la base de desarrollo.
const rootEnv = path.resolve(import.meta.dirname, '../../../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const DEFAULT_OWNER = 'postgresql://dental_owner:dental_owner_dev_only@127.0.0.1:5435/dental';
const DEFAULT_APP = 'postgresql://dental_app:dental_app_dev_only@127.0.0.1:5435/dental';
export const TEST_DATABASE = 'dental_test';

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

export function testUrls(): { owner: string; app: string; ownerAdmin: string } {
  const owner = process.env.DATABASE_OWNER_URL ?? DEFAULT_OWNER;
  const app = process.env.DATABASE_URL ?? DEFAULT_APP;
  return {
    owner: withDatabase(owner, TEST_DATABASE),
    app: withDatabase(app, TEST_DATABASE),
    // Para crear y borrar la base de pruebas hay que conectarse a otra.
    ownerAdmin: withDatabase(owner, 'postgres'),
  };
}

export const TEST_JWT_SECRET = 'test-secret-only-for-tests-0123456789abcdef';
export const TEST_USER_PASSWORD = 'test-password-for-seed-users';
