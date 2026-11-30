// Activa el login del rol de la API (dental_app) con la contraseña de
// DATABASE_APP_PASSWORD. La migración crea el rol sin login para que ninguna
// contraseña quede versionada. Local y CI; en Neon lo hace Terraform.
// Uso: pnpm --filter @dental/api db:app-role (corre después de migrar).
import { existsSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const rootEnv = path.resolve(import.meta.dirname, '../../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const ownerUrl = process.env.DATABASE_OWNER_URL;
const password = process.env.DATABASE_APP_PASSWORD;
if (!ownerUrl || !password) {
  console.error('Faltan DATABASE_OWNER_URL o DATABASE_APP_PASSWORD.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: ownerUrl });
await client.connect();
try {
  // ALTER ROLE no acepta parámetros: se escapa el literal con el cliente.
  await client.query(`ALTER ROLE dental_app LOGIN PASSWORD ${client.escapeLiteral(password)}`);
  console.log('dental_app: login activo.');
} finally {
  await client.end();
}
