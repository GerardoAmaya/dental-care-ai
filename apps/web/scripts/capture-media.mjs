// Captura las imágenes y GIFs del README con Playwright, contra la app local
// (pnpm dev y pnpm db:seed). El dictado y la radiografía llaman al modelo de
// verdad, así que gasta unos centavos de tokens. Necesita ffmpeg para los GIFs.
//
// Uso: node apps/web/scripts/capture-media.mjs [solo-estos,nombres]
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.MEDIA_BASE_URL ?? 'http://localhost:3000';
const OUT = path.resolve(import.meta.dirname, '../../../docs/media');
const RAW = mkdtempSync(path.join(tmpdir(), 'dental-media-'));
const ONLY = process.argv[2]?.split(',');
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const PATIENT = /Sofía Hernández/;
const PATIENT_BIRTH = '1991-04-12';

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

// Sesión de la demo una sola vez; cada captura la reutiliza.
const auth = await (async () => {
  const context = await browser.newContext({ baseURL: BASE });
  const page = await context.newPage();
  await page.goto('/es/login');
  await page.getByRole('button', { name: 'Probar la demo' }).click();
  await page.waitForURL(/\/es\/app$/);
  const state = await context.storageState();
  await context.close();
  return state;
})();

async function contextFor({ viewport, scheme = 'light', session = true, video = false, phone = false }) {
  const context = await browser.newContext({
    baseURL: BASE,
    viewport,
    deviceScaleFactor: video ? 1 : 2,
    colorScheme: scheme,
    reducedMotion: 'no-preference',
    isMobile: phone,
    hasTouch: phone,
    storageState: session ? auth : undefined,
    recordVideo: video ? { dir: RAW, size: viewport } : undefined,
  });
  // Sin el indicador de Next en modo dev.
  await context.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'nextjs-portal { display: none !important; }';
      document.head.append(style);
    });
  });
  return context;
}

// Desplaza con suavidad hasta dejar el elemento arriba, con un margen.
async function glideTo(page, locator) {
  await locator.evaluate((element) => {
    const top = element.getBoundingClientRect().top + window.scrollY - 24;
    window.scrollTo({ top, behavior: 'smooth' });
  });
  await page.waitForTimeout(900);
}

async function openRecord(page) {
  await page.goto('/es/app');
  await page.getByRole('link', { name: PATIENT }).first().click();
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.locator('canvas').first().waitFor();
  // El 3D termina de acomodar la cámara.
  await page.waitForTimeout(2500);
}

async function startVisit(page) {
  const start = page.getByRole('button', { name: 'Empezar la consulta de hoy' });
  if (await start.isVisible()) await start.click();
  await page
    .getByText(/Consulta de hoy/)
    .first()
    .waitFor();
}

// Link del paciente nuevo, creado desde la ficha.
async function patientLink() {
  const context = await contextFor({ viewport: DESKTOP });
  const page = await context.newPage();
  await page.goto('/es/app');
  await page.getByRole('link', { name: PATIENT }).first().click();
  // Una etapa propuesta, para que el paciente tenga algo que firmar.
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.waitForTimeout(1000);
  if ((await page.getByText('Propuesta', { exact: true }).count()) === 0) {
    const builder = page.getByRole('group', { name: 'Tratamientos para la nueva etapa' });
    await builder.getByRole('checkbox').first().check();
    await page.getByRole('combobox', { name: 'Nombre de la etapa' }).fill('Primera etapa');
    await page.getByRole('button', { name: /^Crear etapa con/ }).click();
    await page.getByText('Propuesta', { exact: true }).first().waitFor();
  }
  await page.getByRole('button', { name: 'Crear link' }).click();
  const field = page.getByRole('textbox', { name: 'Copiar link' });
  await field.waitFor();
  const url = await field.inputValue();
  await context.close();
  return url;
}

async function openPatientPlan(page, url) {
  await page.goto(url);
  await page.getByLabel('Fecha de nacimiento').fill(PATIENT_BIRTH);
  await page.getByRole('button', { name: 'Ver mi plan' }).click();
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.waitForTimeout(2500);
}

async function shot(name, options, prepare) {
  if (ONLY && !ONLY.includes(name)) return;
  const context = await contextFor(options);
  const page = await context.newPage();
  await prepare(page);
  await page.screenshot({ path: path.join(options.dir ?? OUT, `${name}.png`), fullPage: options.fullPage ?? false });
  await context.close();
  console.log(`listo ${name}.png`);
}

// Graba la escena y la convierte en GIF desde el momento en que empieza lo
// interesante (mark), para no incluir la carga de la página.
async function clip(name, options, run) {
  if (ONLY && !ONLY.includes(name)) return;
  const context = await contextFor({ ...options, video: true });
  const opened = Date.now();
  const page = await context.newPage();
  let from = 0;
  await run(page, () => {
    from = (Date.now() - opened) / 1000;
  });
  const to = (Date.now() - opened) / 1000;
  await context.close();
  const video = await page.video().path();
  const width = options.gifWidth ?? 960;
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-ss',
    from.toFixed(2),
    '-t',
    (to - from).toFixed(2),
    '-i',
    video,
    '-vf',
    `fps=12,scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
    path.join(OUT, `${name}.gif`),
  ]);
  console.log(`listo ${name}.gif (${(to - from).toFixed(1)} s)`);
}

// 1. La portada: el dictado y la radiografía leídos por la IA, en bucle.
await clip('landing', { viewport: { width: 1280, height: 800 }, session: false, gifWidth: 900 }, async (page, mark) => {
  await page.goto('/es');
  await page.locator('canvas').first().waitFor();
  mark();
  await page.waitForTimeout(23_000);
});

// 2. Dictado: texto libre a hallazgos propuestos que el doctor confirma.
await clip('dictation', { viewport: { width: 1280, height: 800 } }, async (page, mark) => {
  await openRecord(page);
  await startVisit(page);
  const box = page.getByLabel('Texto del dictado');
  await box.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -120));
  await page.waitForTimeout(600);
  mark();
  await box.click();
  await box.pressSequentially(
    'Caries distal en la 25 y caries oclusal en la 47. Se planifica sellante en la 37 y extracción de la 38.',
    {
      delay: 28,
    },
  );
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Proponer hallazgos' }).click();
  await page.getByRole('button', { name: /^Agregar \d+ hallazgo/ }).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await glideTo(page, page.getByRole('heading', { name: 'Propuesta de la IA' }));
  await page.waitForTimeout(3500);
});

// 3. Radiografía: la IA lee una panorámica sintética y se califica sola.
await clip('radiograph', { viewport: { width: 1280, height: 800 } }, async (page, mark) => {
  await openRecord(page);
  await startVisit(page);
  const tab = page.getByRole('tab', { name: 'Radiografía' });
  await tab.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -120));
  await page.waitForTimeout(600);
  mark();
  await tab.click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Usar una radiografía de ejemplo' }).click();
  await page.getByRole('button', { name: 'Leer con IA' }).waitFor();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Leer con IA' }).click();
  await page.getByText(/La IA encontró \d+ de \d+/).waitFor({ timeout: 40_000 });
  await page.waitForTimeout(800);
  await glideTo(page, page.getByText(/La IA encontró \d+ de \d+/));
  await page.waitForTimeout(4000);
});

// 4. La boca en 3D: los ángulos rápidos de la cámara.
await clip('mouth-3d', { viewport: { width: 1280, height: 800 }, gifWidth: 900 }, async (page, mark) => {
  await openRecord(page);
  const viewer = page.getByRole('region', { name: 'Vista 3D' });
  // La vista entera bajo el encabezado fijo: la boca, sus etiquetas y la leyenda.
  await viewer.evaluate((element) => {
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 84);
  });
  await page.waitForTimeout(800);
  mark();
  // Las etiquetas: pasar el puntero por una resalta su pieza en la boca.
  for (const label of await viewer.locator('button[data-status]:visible').all()) {
    await label.hover();
    await page.waitForTimeout(700);
  }
  // Un clic fija una muela: las demás se desvanecen y la cámara la pone de
  // frente; otro clic la suelta.
  const molar = viewer
    .locator('button[data-status]:visible')
    .filter({ hasText: /^\s*3[5-8]/ })
    .first();
  const pinned = (await molar.count()) ? molar : viewer.locator('button[data-status]:visible').last();
  await pinned.click();
  await viewer.getByRole('heading', { name: 'Vista 3D' }).hover();
  await page.waitForTimeout(2600);
  await pinned.click();
  await viewer.getByRole('heading', { name: 'Vista 3D' }).hover();
  await page.waitForTimeout(1200);
  await viewer.getByRole('button', { name: 'Ver de frente' }).click();
  await page.waitForTimeout(1500);
  for (const view of [
    'Ver desde el lado derecho del paciente',
    'Ver desde arriba',
    'Ver desde el lado izquierdo del paciente',
    'Ver de frente',
  ]) {
    await viewer.getByRole('button', { name: view }).click();
    await page.waitForTimeout(1900);
  }
});

// 5. Capturas fijas, en escritorio y celular, en ambos temas.
await shot('record', { viewport: DESKTOP }, openRecord);

await shot('clinic-home', { viewport: DESKTOP, scheme: 'dark' }, async (page) => {
  await page.goto('/es/app');
  await page.getByRole('link', { name: PATIENT }).first().waitFor();
  // La lista entra escalonada: se espera a que termine.
  await page.waitForTimeout(2000);
});

await shot('dashboard', { viewport: DESKTOP, scheme: 'dark' }, async (page) => {
  await page.goto('/es/app');
  await page.getByRole('link', { name: 'Panel' }).click();
  await page.getByRole('img', { name: /% aceptado/ }).waitFor();
  await page.waitForTimeout(1500);
});

const needsLink = [
  'phone-mouth-light',
  'phone-mouth-dark',
  'phone-sign-light',
  'phone-sign-dark',
  'patient-phone',
  'patient-phone-dark',
  'presentation',
  'patient-light',
  'patient-dark',
  'presentation-light',
  'presentation-dark',
].some((name) => !ONLY || ONLY.includes(name));
const link = needsLink ? await patientLink() : '';

await shot('patient-phone', { viewport: PHONE, session: false, phone: true }, (page) => openPatientPlan(page, link));

await shot('patient-phone-dark', { viewport: PHONE, scheme: 'dark', session: false, phone: true }, async (page) => {
  await openPatientPlan(page, link);
  await page
    .getByRole('heading', { name: /Tu plan/ })
    .first()
    .scrollIntoViewIfNeeded()
    .catch(() => {});
  await page.evaluate(() => window.scrollBy(0, 700));
  await page.waitForTimeout(800);
});

await shot('presentation', { viewport: DESKTOP, session: false }, async (page) => {
  await openPatientPlan(page, link);
  await page.getByRole('button', { name: 'Ver el plan paso a paso' }).click();
  await page.getByText(/Paso 1 de/).waitFor();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page.waitForTimeout(3000);
});

// 6. Las capturas de la portada (public/landing), en los dos temas: la ficha
// en una laptop y el plan en un celular; después, una ventana por función
// (la propuesta del dictado, el panel y la presentación).
const LANDING = path.resolve(import.meta.dirname, '../public/landing');
const LAPTOP = { width: 1280, height: 800 };
const WINDOW = { width: 1280, height: 760 };
for (const scheme of ['light', 'dark']) {
  await shot(`record-${scheme}`, { viewport: LAPTOP, scheme, dir: LANDING }, openRecord);
  await shot(`patient-${scheme}`, { viewport: PHONE, scheme, session: false, phone: true, dir: LANDING }, (page) =>
    openPatientPlan(page, link),
  );
  // Los teléfonos del paciente: su boca en 3D con las piezas y la firma.
  await shot(
    `phone-mouth-${scheme}`,
    { viewport: PHONE, scheme, session: false, phone: true, dir: LANDING },
    async (page) => {
      await openPatientPlan(page, link);
      await page.getByRole('heading', { name: 'Tu boca en 3D' }).evaluate((element) => {
        window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 84);
      });
      await page.waitForTimeout(2500);
    },
  );
  await shot(
    `phone-sign-${scheme}`,
    { viewport: PHONE, scheme, session: false, phone: true, dir: LANDING },
    async (page) => {
      await openPatientPlan(page, link);
      // La etapa se ubica por su título: al abrirla, el botón cambia de nombre.
      const title = await page
        .getByRole('listitem')
        .filter({ has: page.getByRole('button', { name: 'Leer y firmar' }) })
        .first()
        .getByRole('heading')
        .first()
        .innerText();
      const stage = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: title }) });
      await stage.getByRole('button', { name: 'Leer y firmar' }).click();
      await stage.getByRole('textbox', { name: 'Tu nombre completo' }).fill('Sofía Hernández Alvarado');
      // Una firma a mano alzada sobre el recuadro.
      const pad = stage.locator('canvas').first();
      await pad.scrollIntoViewIfNeeded();
      const box = await pad.boundingBox();
      if (box) {
        const at = (x, y) => [box.x + box.width * x, box.y + box.height * y];
        // Bucles de letra cursiva y un trazo final, como una firma de verdad.
        const loops = Array.from({ length: 60 }, (_, index) => {
          const t = index / 59;
          return [0.1 + 0.62 * t + 0.035 * Math.cos(t * 26), 0.56 - 0.2 * Math.sin(t * 26) * (0.6 + 0.4 * t)];
        });
        const strokes = [
          loops,
          [
            [0.66, 0.74],
            [0.78, 0.7],
            [0.9, 0.6],
          ],
        ];
        for (const stroke of strokes) {
          await page.mouse.move(...at(...stroke[0]));
          await page.mouse.down();
          for (const point of stroke.slice(1)) await page.mouse.move(...at(...point), { steps: 2 });
          await page.mouse.up();
        }
      }
      await stage.getByRole('checkbox', { name: 'Leí el consentimiento y lo acepto' }).check();
      // Es el final de la página: sin el pie, la firma queda abajo y se ve el
      // consentimiento arriba.
      await page.addStyleTag({ content: 'body > footer { display: none; }' });
      await pad.evaluate((element) => {
        window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 260);
      });
      await page.waitForTimeout(800);
    },
  );
  await shot(`dictation-${scheme}`, { viewport: WINDOW, scheme, dir: LANDING }, async (page) => {
    await openRecord(page);
    await startVisit(page);
    const box = page.getByLabel('Texto del dictado');
    await box.fill(
      'Caries distal en la 25 y caries oclusal en la 47. Se planifica sellante en la 37 y extracción de la 38.',
    );
    await page.getByRole('button', { name: 'Proponer hallazgos' }).click();
    await page.getByRole('button', { name: /^Agregar \d+ hallazgo/ }).waitFor({ timeout: 30_000 });
    await glideTo(page, page.getByRole('heading', { name: 'Propuesta de la IA' }));
    await page.evaluate(() => window.scrollBy(0, -140));
    await page.waitForTimeout(800);
  });
  await shot(`dashboard-${scheme}`, { viewport: WINDOW, scheme, dir: LANDING }, async (page) => {
    await page.goto('/es/app');
    await page.getByRole('link', { name: 'Panel' }).click();
    await page.getByRole('img', { name: /% aceptado/ }).waitFor();
    // Sin el encabezado del sitio: la ventana empieza en el panel.
    await page.evaluate(() => window.scrollTo(0, 150));
    await page.waitForTimeout(1500);
  });
  await shot(`presentation-${scheme}`, { viewport: WINDOW, scheme, session: false, dir: LANDING }, async (page) => {
    await openPatientPlan(page, link);
    await page.getByRole('button', { name: 'Ver el plan paso a paso' }).click();
    await page.getByText(/Paso 1 de/).waitFor();
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.waitForTimeout(3000);
  });
}

await browser.close();
rmSync(RAW, { recursive: true, force: true });
console.log(`Listo en ${path.relative(process.cwd(), OUT)}`);
