import { defineConfig } from 'vitest/config';

// Pruebas de API contra Postgres (dental_test, nunca dental). El globalSetup
// crea la base, migra, activa dental_app y siembra.
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['./test/support/global-setup.ts'],
    // Los archivos comparten la base: uno a la vez.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
