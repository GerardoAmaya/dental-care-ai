import { expect, test } from '@playwright/test';

// Flujo de la fase 0: entrar con la demo, ver la clínica y sus pacientes,
// sobrevivir al vencimiento del access token y salir.

test('sin sesión, la app manda al login', async ({ page }) => {
  await page.goto('/es/app');
  await expect(page).toHaveURL(/\/es\/login$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Entrar' })).toBeVisible();
});

test('contraseña equivocada muestra el error traducido', async ({ page }) => {
  await page.goto('/es/login');
  await page.getByLabel('Correo').fill('duena@losvolcanes.test');
  await page.getByLabel('Contraseña').fill('equivocada');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByText('Correo o contraseña incorrectos.')).toBeVisible();
  await expect(page).toHaveURL(/\/es\/login$/);
});

test('demo de un clic: clínica, pacientes, refresco silencioso y salida', async ({ page, context }) => {
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hola, Dra. Ana Lucía Ramírez');
  await expect(page.getByText('Clínica Dental Los Volcanes')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('8 pacientes');
  await expect(page.getByRole('listitem')).toHaveCount(8);

  // Las cookies de sesión no son legibles desde JavaScript.
  expect(await page.evaluate(() => document.cookie)).not.toMatch(/dc_access|dc_refresh/);

  // Access token vencido: la página se recupera sola con el refresh token.
  await context.clearCookies({ name: 'dc_access' });
  await page.reload();
  await expect(page).toHaveURL(/\/es\/app$/);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('8 pacientes');

  // Cambio de idioma con la sesión activa.
  await page.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(/\/en\/app$/);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('8 patients');

  // Salir revoca la sesión: volver a /app manda al login.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/en\/login$/);
  await page.goto('/en/app');
  await expect(page).toHaveURL(/\/en\/login$/);
});

test('el tema elegido se mantiene al recargar', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/es');
  await page.getByRole('button', { name: 'Cambiar a tema oscuro' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('sin scroll horizontal y con cabeceras de seguridad', async ({ page }) => {
  const response = await page.goto('/es/login');
  const headers = response!.headers();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['content-security-policy']).toContain("connect-src 'self'");
  expect(headers['x-powered-by']).toBeUndefined();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
