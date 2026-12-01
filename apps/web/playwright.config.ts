import { existsSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Flujo completo en un navegador real: web (next start) + API (empaquetada) contra
// la base dental_test, sembrada antes de arrancar la API. Puerto propio (3100) para no
// chocar con otro servidor en el 3000.
const rootEnv = path.resolve(import.meta.dirname, '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3100);
const API_PORT = Number(process.env.E2E_API_PORT ?? 4100);
const WEB_URL = `http://localhost:${WEB_PORT}`;

function testDatabase(url: string): string {
  const parsed = new URL(url);
  parsed.pathname = '/dental_test';
  return parsed.toString();
}

const appDatabaseUrl = testDatabase(
  process.env.DATABASE_URL ?? 'postgresql://dental_app:dental_app_dev_only@127.0.0.1:5435/dental',
);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: WEB_URL, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: [
    {
      // La base se prepara aquí y no en globalSetup: Playwright levanta los
      // servidores antes del globalSetup, y con la API ya conectada a
      // dental_test el dueño no puede borrarla.
      // La API empaquetada, igual que en producción (ADR 0020).
      command: 'pnpm run test:db:prepare && node scripts/bundle.mjs && node bundle/main.mjs',
      cwd: '../api',
      url: `http://127.0.0.1:${API_PORT}/health`,
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'test',
        API_PORT: String(API_PORT),
        DATABASE_URL: appDatabaseUrl,
        WEB_ORIGIN: WEB_URL,
        JWT_SECRET: 'e2e-secret-only-for-tests-0123456789abcdef',
        // Decenas de entradas con la demo por minuto desde una IP: sin esto, el
        // límite real de la demo (10 por minuto) corta las pruebas.
        RATE_LIMIT_SCALE: '20',
        // Dictado con el intérprete por reglas: sin red ni costo (fase 3).
        AI_PROVIDER: 'fake',
        // Pago con el proveedor de pruebas: cobra en el acto (fase 4).
        PAYMENT_PROVIDER: 'fake',
      },
    },
    {
      command: `pnpm exec next start --port ${WEB_PORT}`,
      url: `${WEB_URL}/es`,
      reuseExistingServer: false,
      env: { API_URL: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
