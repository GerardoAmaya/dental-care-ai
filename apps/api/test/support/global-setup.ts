import { execFileSync } from 'node:child_process';
import path from 'node:path';
import pg from 'pg';
import { runSeed } from '../../prisma/seed.js';
import { TEST_DATABASE, TEST_USER_PASSWORD, testUrls } from './test-database.js';

// Antes de las pruebas de API: base dental_test nueva, migraciones, login del
// rol dental_app y semilla. Así cada corrida parte del mismo estado.
export default async function setup(): Promise<void> {
  const urls = testUrls();
  const admin = new pg.Client({ connectionString: urls.ownerAdmin });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DATABASE} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DATABASE}`);
  } finally {
    await admin.end();
  }

  const apiDir = path.resolve(import.meta.dirname, '../..');
  const env = { ...process.env, DATABASE_OWNER_URL: urls.owner };
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], { cwd: apiDir, env, stdio: 'pipe' });
  execFileSync('node', ['scripts/db-app-role.mjs'], { cwd: apiDir, env, stdio: 'pipe' });
  await runSeed(urls.owner, TEST_USER_PASSWORD);
}
