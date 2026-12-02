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
  await expect(page.getByRole('heading', { level: 2, name: '8 pacientes' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Abrir el expediente de/ })).toHaveCount(8);
  // El resumen de lo que hay que mover hoy, al lado de la lista.
  await expect(page.getByRole('heading', { level: 2, name: 'Para mover hoy' })).toBeVisible();

  // Las cookies de sesión no son legibles desde JavaScript.
  expect(await page.evaluate(() => document.cookie)).not.toMatch(/dc_access|dc_refresh/);

  // Access token vencido: la página se recupera sola con el refresh token.
  await context.clearCookies({ name: 'dc_access' });
  await page.reload();
  await expect(page).toHaveURL(/\/es\/app$/);
  await expect(page.getByRole('heading', { level: 2, name: '8 pacientes' })).toBeVisible();

  // Cambio de idioma con la sesión activa.
  await page.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(/\/en\/app$/);
  await expect(page.getByRole('heading', { level: 2, name: '8 patients' })).toBeVisible();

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

test('buscar un paciente sin tildes y abrir su expediente', async ({ page }) => {
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
  await page.getByLabel('Buscar paciente').fill('jose');
  await expect(page.getByRole('link', { name: /^Abrir el expediente de/ })).toHaveCount(1);
  await page.getByRole('link', { name: /José Antonio Martínez/ }).click();
  await expect(page).toHaveURL(/\/es\/app\/patients\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('José Antonio Martínez');
  await expect(page.getByRole('group', { name: 'Odontograma editable de José Antonio Martínez' })).toBeVisible();
  await page.getByRole('link', { name: 'Pacientes' }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
});

test('un expediente que no existe dice por qué', async ({ page }) => {
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
  await page.goto('/es/app/patients/00000000-0000-4000-8000-000000000000');
  await expect(page.getByText('Este paciente no existe o no es de tu clínica.')).toBeVisible();
});

test('la portada arma la consulta de ejemplo hasta el total', async ({ page }) => {
  // La animación completa dura unos 25 s; en CI, sin GPU, más del doble.
  test.setTimeout(180_000);
  await page.goto('/es');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Odontología asistida por IA.');
  // Primero el dictado ($1,540); después la IA lee la radiografía y la caries
  // confirmada suma una resina ($1,585).
  await expect(page.getByText('$1,540')).toBeVisible({ timeout: 75_000 });
  await expect(
    page.getByRole('img', { name: 'Radiografía panorámica sintética de la consulta de ejemplo' }),
  ).toBeVisible();
  await expect(page.getByText('$1,585')).toBeVisible({ timeout: 75_000 });
  await expect(page.getByRole('status').filter({ hasText: 'confirmada por la dentista' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ver de nuevo' })).toBeVisible();
});

test('con movimiento reducido la consulta aparece completa de inmediato', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/es');
  await expect(page.getByText('$1,585')).toBeVisible({ timeout: 1_500 });
});

test('repetir la consulta con el teclado no pierde el foco', async ({ page }) => {
  // La misma animación de unos 25 s; en CI, sin GPU, más del doble.
  test.setTimeout(120_000);
  await page.goto('/es');
  const replay = page.getByRole('button', { name: 'Ver de nuevo' });
  await expect(page.getByText('$1,585')).toBeVisible({ timeout: 75_000 });
  await replay.focus();
  await page.keyboard.press('Enter');
  await expect(replay).toBeFocused();
  await expect(replay).toHaveAttribute('aria-disabled', 'true');
});

test('el resumen filtra la lista: quién tiene una etapa por firmar', async ({ page }) => {
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
  const filter = page.getByRole('button', { name: /con una etapa por firmar/ });
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: /^Abrir el expediente de/ })).toHaveCount(1);
  await expect(page.getByRole('link', { name: /José Antonio Martínez/ })).toContainText('Por firmar');
  await page.getByRole('button', { name: 'Ver todos' }).click();
  await expect(page.getByRole('link', { name: /^Abrir el expediente de/ })).toHaveCount(8);
});

test('el buscador anuncia cuántos pacientes coinciden', async ({ page }) => {
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
  await page.getByLabel('Buscar paciente').fill('a');
  await expect(page.getByRole('status')).toHaveText(/^\d+ de 8$/);
});

test('registrar hallazgos solo con el teclado, deshacer y ver el presupuesto', async ({ page }, testInfo) => {
  // Una paciente por proyecto: celular y escritorio comparten la base.
  const patient = testInfo.project.name === 'mobile' ? /Gabriela Portillo/ : /Luis Fernando Cruz/;
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
  await page.getByRole('link', { name: patient }).click();
  await page.getByRole('button', { name: 'Empezar la consulta de hoy' }).click();
  await expect(page.getByText(/Consulta de hoy/)).toBeVisible();

  const editor = page.getByRole('group', { name: /Odontograma editable/ });
  await editor.focus();
  // Pieza 16 (inicial) -> 15, superficie vestibular (2), caries (C) en diagnóstico.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('2');
  await page.keyboard.press('c');
  await expect(
    page.getByRole('status').filter({ hasText: 'Registrado: caries en 15 vestibular, diagnóstico.' }),
  ).toBeVisible();
  const total = page.getByRole('region', { name: 'Presupuesto' }).locator('p', { hasText: 'Total' });
  await expect(total).toContainText('$45');

  // Abajo a la 45 y corona (O) planeada: el total suma la corona.
  await page.getByRole('radio', { name: 'Plan', exact: true }).check();
  await editor.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('o');
  await expect(total).toContainText('$365');

  // Ctrl+Z deshace la corona; el historial guarda las tres operaciones.
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('status').filter({ hasText: 'Se deshizo' })).toBeVisible();
  await expect(total).toContainText('$45');
  const history = page.getByRole('region', { name: 'Historial', exact: true });
  await expect(history.getByText(/quitó corona en 45/)).toBeVisible();
  // El historial de la pieza 45 muestra lo mismo, solo de esa pieza.
  await expect(page.getByRole('heading', { name: 'Historial de la pieza' })).toBeVisible();

  // Al recargar, todo sigue ahí: se guardó en la API.
  await page.reload();
  await expect(page.getByRole('region', { name: 'Presupuesto' }).locator('p', { hasText: 'Total' })).toContainText(
    '$45',
  );
});

test('la dentista ve los precios pero no los cambia', async ({ page }) => {
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
  await page.getByRole('link', { name: 'Precios' }).click();
  await expect(page.getByText('Solo la dueña o el dueño de la clínica puede cambiar los precios.')).toBeVisible();
  // Sin permiso de cambiarlos, los precios se muestran como texto, sin campos.
  await expect(page.getByText('$45', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Guardar precios' })).toHaveCount(0);
});

test('la dueña cambia un precio y queda guardado', async ({ page }) => {
  await page.goto('/es/login');
  await page.getByLabel('Correo').fill('duena@losvolcanes.test');
  await page.getByLabel('Contraseña').fill('test-password-for-seed-users');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
  await page.getByRole('link', { name: 'Precios' }).click();
  await page.getByLabel('Sellante').fill('27.50');
  await page.getByRole('button', { name: 'Guardar precios' }).click();
  await expect(page.getByText('Precios guardados.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Sellante')).toHaveValue('27.50');
});

test('la dentista manda el link y la paciente lo abre en otro navegador', async ({ page, browser }) => {
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
  await page.getByRole('link', { name: /Sofía Hernández/ }).click();
  await page.getByRole('button', { name: 'Crear link' }).click();
  const linkField = page.getByRole('textbox', { name: 'Copiar link' });
  await expect(linkField).toHaveValue(/\/es\/p#[A-Za-z0-9_-]{43}$/);
  const url = await linkField.inputValue();
  // El mensaje de WhatsApp lleva el link y la clínica, sin datos clínicos.
  const whatsapp = await page.getByRole('link', { name: 'Mandar por WhatsApp' }).getAttribute('href');
  expect(decodeURIComponent(whatsapp!)).toContain(url);
  expect(decodeURIComponent(whatsapp!)).not.toMatch(/caries|implante|Sofía/);

  // La paciente, en su propio navegador y sin sesión.
  const patientContext = await browser.newContext();
  const patient = await patientContext.newPage();
  await patient.goto(url);
  await patient.getByLabel('Fecha de nacimiento').fill('2000-01-01');
  await patient.getByRole('button', { name: 'Ver mi plan' }).click();
  await expect(patient.getByText('La fecha no coincide.')).toBeVisible();
  await patient.getByLabel('Fecha de nacimiento').fill('1991-04-12');
  await patient.getByRole('button', { name: 'Ver mi plan' }).click();
  await expect(patient.getByRole('heading', { level: 1 })).toHaveText('Hola, Sofía');
  await expect(patient.getByText('Plan de Clínica Dental Los Volcanes')).toBeVisible();
  await expect(patient.getByRole('heading', { name: 'Implante' })).toBeVisible();
  // La boca en 3D, o el odontograma 2D si el navegador no tiene WebGL.
  await expect(patient.getByRole('heading', { name: 'Tu boca en 3D' })).toBeVisible();
  await expect(patient.locator('canvas').or(patient.getByText('Este dispositivo no muestra 3D.'))).toBeVisible();
  // El total sale arriba, en el resumen, y al final de la lista de tratamientos.
  await expect(patient.getByText('Total del plan')).toHaveCount(2);
  await expect(patient.getByText(/^\d+ tratamientos en tu plan$/)).toBeVisible();

  // Modo presentación: paso a paso, con botones y con las flechas.
  await patient.getByRole('button', { name: 'Ver el plan paso a paso' }).click();
  await expect(patient.getByText('Paso 1 de 5')).toBeVisible();
  await patient.getByRole('button', { name: 'Siguiente' }).click();
  await expect(patient.getByText('Paso 2 de 5')).toBeVisible();
  await patient.keyboard.press('ArrowRight');
  await expect(patient.getByText('Paso 3 de 5')).toBeVisible();
  await patient.keyboard.press('Escape');
  await expect(patient.getByRole('button', { name: 'Ver el plan paso a paso' })).toBeVisible();
  await patientContext.close();
});

test('un link incompleto lo dice sin pedir la fecha', async ({ page }) => {
  await page.goto('/es/p#incompleto');
  await expect(page.getByText('Este link no es válido.')).toBeVisible();
  await expect(page.getByLabel('Fecha de nacimiento')).toHaveCount(0);
});

test('cambiar de idioma en el link del paciente conserva el token', async ({ page }) => {
  const token = 'a'.repeat(43);
  await page.goto(`/es/p#${token}`);
  await page.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(new RegExp(`/en/p#${token}$`));
  await expect(page.getByLabel('Birth date')).toBeVisible();
});

test('dictar, desmarcar lo que no va, agregar y guardar la nota', async ({ page }, testInfo) => {
  const patient = testInfo.project.name === 'mobile' ? /Daniela Rivas/ : /Ricardo Flores/;
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await expect(page).toHaveURL(/\/es\/app$/);
  await page.getByRole('link', { name: patient }).click();
  await page.getByRole('button', { name: 'Empezar la consulta de hoy' }).click();

  await page
    .getByRole('textbox', { name: 'Texto del dictado' })
    .fill('Caries oclusal en la 16. Se planifica endodoncia de la 36. Hola.');
  await page.getByRole('button', { name: 'Proponer hallazgos' }).click();

  // La propuesta llega con dos hallazgos y lo que no se entendió.
  const proposal = page.getByRole('list').filter({ has: page.getByRole('checkbox') });
  await expect(proposal.getByRole('checkbox')).toHaveCount(2);
  await expect(page.getByText('No se entendió')).toBeVisible();
  await expect(page.getByText('Hola', { exact: true })).toBeVisible();

  // Nada entró todavía: el total sigue en cero.
  const total = page.getByRole('region', { name: 'Presupuesto' }).locator('p', { hasText: 'Total' });
  await expect(total).toContainText('$0');

  // Se desmarca la endodoncia y se agrega solo la caries.
  await proposal.getByRole('checkbox', { name: /endodoncia/i }).uncheck();
  await page.getByRole('button', { name: 'Agregar 1 hallazgo' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Se agregó 1 hallazgo del dictado.' })).toBeVisible();
  await expect(page.getByText(/registró caries en 16 oclusal \(por dictado\)/)).toBeVisible();
  // La caries se cotiza como resina; la endodoncia desmarcada no entra.
  await expect(total).toContainText('$45');

  // La nota: borrador de la IA, se revisa y se guarda.
  await page.getByRole('button', { name: 'Redactar borrador con IA' }).click();
  await expect(page.getByRole('textbox', { name: 'Nota de la consulta' })).toHaveValue(/Nota de prueba/);
  await expect(page.getByText('Borrador de la IA sin guardar.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Guardar nota' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Nota guardada.' })).toBeVisible();
  await expect(page.getByText(/Partió de un borrador de la IA/)).toBeVisible();

  await page.reload();
  await expect(page.getByText(/registró caries en 16 oclusal \(por dictado\)/)).toBeVisible();
  await expect(page.getByText(/Partió de un borrador de la IA/)).toBeVisible();
});

test('la dentista arma una etapa y la paciente la firma y la paga desde el link', async ({
  page,
  browser,
}, testInfo) => {
  const stageName = `Etapa ${testInfo.project.name}`;
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await page.getByRole('link', { name: /Sofía Hernández/ }).click();

  // Un tratamiento pendiente a una etapa nueva.
  const builder = page.getByRole('group', { name: 'Tratamientos para la nueva etapa' });
  await builder.getByRole('checkbox').first().check();
  await page.getByRole('combobox', { name: 'Nombre de la etapa' }).fill(stageName);
  await page.getByRole('button', { name: 'Crear etapa con 1 tratamiento' }).click();
  const staffStage = page.getByRole('listitem').filter({ hasText: stageName });
  await expect(staffStage.getByText('Propuesta')).toBeVisible();

  await page.getByRole('button', { name: 'Crear link' }).click();
  const url = await page.getByRole('textbox', { name: 'Copiar link' }).inputValue();

  const patientContext = await browser.newContext();
  const patient = await patientContext.newPage();
  await patient.goto(url);
  await patient.getByLabel('Fecha de nacimiento').fill('1991-04-12');
  await patient.getByRole('button', { name: 'Ver mi plan' }).click();
  await expect(patient.getByRole('heading', { name: 'Tu plan por etapas' })).toBeVisible();

  const stage = patient
    .getByRole('listitem')
    .filter({ has: patient.getByRole('heading', { name: new RegExp(stageName) }) });
  await stage.getByRole('button', { name: 'Leer y firmar' }).click();
  await stage.getByRole('textbox', { name: 'Tu nombre completo' }).fill('Sofía Hernández Alvarado');
  // Firma con el nombre escrito: la alternativa a dibujar, también para teclado.
  await stage.getByRole('button', { name: 'Usar mi nombre como firma' }).click();
  await stage.getByRole('checkbox', { name: 'Leí el consentimiento y lo acepto' }).check();
  await stage.getByRole('button', { name: 'Firmar la etapa' }).click();
  await expect(patient.getByRole('status').filter({ hasText: 'Etapa firmada.' })).toBeVisible();
  await expect(stage.getByText('Firmada por Sofía Hernández Alvarado.')).toBeVisible();

  // El PDF firmado se abre desde el link.
  const pdfHref = await stage.getByRole('link', { name: 'Ver el PDF' }).getAttribute('href');
  const pdf = await patient.request.get(pdfHref!);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

  await stage.getByRole('button', { name: /^Pagar \$/ }).click();
  await expect(patient.getByRole('status').filter({ hasText: 'Pago recibido.' })).toBeVisible();
  await expect(stage.getByText('Pagada')).toBeVisible();
  await patientContext.close();

  // La ficha se actualiza sola.
  await expect(staffStage.getByText('Pagada')).toBeVisible({ timeout: 12_000 });
});

test('el panel muestra a quién recordar y la línea de tiempo compara consultas', async ({ page }) => {
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await page.getByRole('link', { name: 'Panel' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Panel de la clínica' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Aceptación de planes' })).toBeVisible();
  await expect(page.getByRole('img', { name: /% aceptado/ })).toBeVisible();

  // Indicadores del mes con su variación; tocarlos cambia la gráfica.
  await expect(page.getByRole('radio', { name: /Cobrado/ })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: /Consultas/ }).click();
  await expect(page.getByRole('figure', { name: 'Consultas' })).toBeVisible();
  await page.getByRole('radio', { name: '12 meses' }).click();
  await expect(page.getByRole('figure', { name: 'Consultas' }).locator('tbody tr')).toHaveCount(12);

  // José lleva 35 días sin venir con plan pendiente; el recordatorio no lleva
  // datos clínicos.
  const reminder = page.getByRole('row').filter({ hasText: 'José Antonio Martínez' });
  await expect(reminder).toContainText('hace 35 días');
  const href = await reminder.getByRole('link', { name: 'Recordar por WhatsApp' }).getAttribute('href');
  expect(decodeURIComponent(href!)).toMatch(/^https:\/\/wa\.me\/\?text=Hola José/);
  expect(decodeURIComponent(href!)).not.toMatch(/corona|implante|endodoncia|caries/i);

  await reminder.getByRole('link', { name: 'José Antonio Martínez' }).click();
  await expect(page.getByRole('heading', { name: 'Línea de tiempo' })).toBeVisible();
  const slider = page.getByRole('slider', { name: 'Consulta' });
  await expect(slider).toHaveAttribute('aria-valuetext', /consulta 3 de 3/);
  const mouthTitle = page.getByRole('region', { name: /La boca en 3D el/ }).getByRole('heading', { level: 3 });
  const lastVisitTitle = (await mouthTitle.textContent())!;
  await slider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuetext', /consulta 2 de 3/);
  await expect(page.getByText(/4 cambios en esa consulta/)).toBeVisible();
  // El 3D sigue al deslizador: muestra la boca de esa consulta, sin "Hoy".
  const mouth = page.getByRole('region', { name: /La boca en 3D el/ });
  await expect(mouthTitle).not.toHaveText(lastVisitTitle);
  await expect(mouth.locator('canvas').or(mouth.getByText('Este dispositivo no muestra 3D.'))).toBeVisible();
  await expect(mouth.getByRole('radio', { name: 'Realista' })).toBeVisible();
  await expect(mouth.getByRole('radio', { name: 'Hoy' })).toHaveCount(0);

  // Comparar con la primera consulta: la endodoncia de la 36 pasó a realizada.
  await page.getByRole('combobox', { name: 'Comparar con' }).selectOption({ index: 1 });
  await expect(page.getByRole('heading', { name: /Qué cambió del/ })).toBeVisible();
  await expect(page.getByText('En 36, endodoncia pasó de plan a realizado')).toBeVisible();
});

test('la radiografía de ejemplo se lee con IA y muestra la calificación y las respuestas', async ({
  page,
}, testInfo) => {
  const patient = testInfo.project.name === 'mobile' ? /Gabriela Portillo/ : /Luis Fernando Cruz/;
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await page.getByRole('link', { name: patient }).click();
  await page.getByText(/Consulta de hoy, atiende|empieza la consulta de hoy/).waitFor();
  const start = page.getByRole('button', { name: 'Empezar la consulta de hoy' });
  if (await start.isVisible()) await start.click();

  // Dictado y radiografía viven en pestañas: la de radiografía se abre primero.
  await page.getByRole('tab', { name: 'Radiografía' }).click();
  const panel = page.getByRole('region', { name: 'Radiografía con IA' });
  await expect(panel.getByText(/sugerencia, no un diagnóstico/)).toBeVisible();
  await panel.getByRole('button', { name: 'Usar una radiografía de ejemplo' }).click();
  await expect(panel.getByRole('img', { name: 'Radiografía panorámica sintética del paciente' })).toBeVisible();
  await panel.getByRole('button', { name: 'Leer con IA' }).click();
  // El modelo de pruebas no ve imágenes: no encuentra nada y lo dice, con las
  // respuestas a la vista.
  await expect(panel.getByText(/La IA encontró 0 de \d+ caries ocultas/)).toBeVisible();
  await expect(panel.getByText(/Las caries ocultas eran:/)).toBeVisible();
  await expect(panel.getByRole('status').filter({ hasText: 'La IA no encontró nada nuevo' })).toBeVisible();
});

test('la vista 3D gira a un ángulo, acerca y vuelve al inicio con botones', async ({ page }) => {
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await page.getByRole('link', { name: /Sofía Hernández/ }).click();
  const panel = page.getByRole('region', { name: 'Vista 3D' });
  await expect(panel.locator('canvas').or(panel.getByText('Este dispositivo no muestra 3D.'))).toBeVisible();
  // Sin WebGL no hay cámara que mover: la prueba termina en el respaldo 2D.
  if (!(await panel.locator('canvas').isVisible())) return;
  await expect(panel.getByText('Giro 0°')).toBeVisible();
  await panel.getByRole('button', { name: 'Ver desde el lado izquierdo del paciente' }).click();
  await expect(panel.getByText('Giro 75°')).toBeVisible();
  await panel.getByRole('button', { name: 'Acercar' }).click();
  await expect(panel.getByText('Zoom 125 %')).toBeVisible();
  await panel.getByRole('button', { name: 'Volver a la vista inicial' }).click();
  await expect(panel.getByText('Giro 0°')).toBeVisible();
  await expect(panel.getByText('Zoom 100 %')).toBeVisible();
});

test('las etiquetas de la vista 3D dicen qué tiene cada pieza y la seleccionan', async ({ page }) => {
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await page.getByRole('link', { name: /Daniela Rivas/ }).click();
  const panel = page.getByRole('region', { name: 'Vista 3D' });
  await expect(panel.locator('canvas').or(panel.getByText('Este dispositivo no muestra 3D.'))).toBeVisible();
  if (!(await panel.locator('canvas').isVisible())) return;
  // La leyenda explica los colores del odontograma.
  const legend = panel.getByRole('list', { name: 'Qué significa cada color' });
  await expect(legend).toContainText('Pendiente');
  await expect(legend).toContainText('Realizado');
  // Una etiqueta por pieza con hallazgos; tocarla la selecciona en la ficha.
  const label = panel.locator('button[data-status]:visible').first();
  const tooth = (await label.locator('span').first().innerText()).trim();
  await label.click();
  await expect(label).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: new RegExp(`pieza ${tooth}\\b`) })).toBeVisible();
  // El interruptor las apaga.
  await panel.getByRole('button', { name: 'Etiquetas' }).click();
  await expect(panel.locator('button[data-status]')).toHaveCount(0);
});

test('después de salir, Probar la demo vuelve a entrar', async ({ page }) => {
  await page.goto('/es');
  const demo = page.getByRole('main').getByRole('button', { name: 'Probar la demo' }).first();
  await demo.click();
  await expect(page.getByRole('link', { name: /Sofía Hernández/ })).toBeVisible();
  await page.getByRole('button', { name: /Salir/ }).click();
  await expect(page).toHaveURL(/\/es\/login$/);
  // La portada vuelve como se dejó (Next la conserva oculta): el botón no puede
  // quedar en "cargando".
  await page.getByRole('link', { name: 'Dental Care AI, inicio' }).click();
  await expect(page).toHaveURL(/\/es$/);
  await expect(demo).toBeEnabled();
  await demo.click();
  await expect(page.getByRole('link', { name: /Sofía Hernández/ })).toBeVisible();
});
