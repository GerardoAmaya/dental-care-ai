import { existsSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'prisma/config';

// El CLI de Prisma 7 no carga .env solo: se carga el de la raíz del monorepo
// (sin imprimirlo). El CLI usa el rol dueño (DATABASE_OWNER_URL): migra y siembra.
// La API usa dental_app (DATABASE_URL). Sin variable, el Postgres local de Docker.
const rootEnv = path.resolve(import.meta.dirname, '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const LOCAL_DATABASE_URL = 'postgresql://dental_owner:dental_owner_dev_only@127.0.0.1:5435/dental';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_OWNER_URL ?? LOCAL_DATABASE_URL },
});
