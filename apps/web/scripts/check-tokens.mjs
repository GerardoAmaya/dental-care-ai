// Revisa que ningún estilo ni componente use colores sueltos: todo pasa por
// los tokens de @dental/ui (regla de CLAUDE.md, "Diseño").
// Uso: pnpm --filter @dental/web lint
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCAN = ['app', 'components', 'styles'];
// Excepción con motivo: el color de la barra del navegador es un metadato,
// no un estilo, y no puede leer variables CSS.
const ALLOWED_LINES = [/\{ media: '\(prefers-color-scheme: (light|dark)\)', color: '#[0-9a-f]{6}' \}/];

const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/;

async function* files(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (/\.(css|tsx?)$/.test(entry.name)) yield full;
  }
}

const problems = [];
for (const dir of SCAN) {
  for await (const file of files(path.join(ROOT, dir))) {
    const relative = path.relative(ROOT, file);
    const isCode = /\.tsx?$/.test(file);
    (await readFile(file, 'utf8')).split('\n').forEach((line, index) => {
      if (ALLOWED_LINES.some((pattern) => pattern.test(line))) return;
      // En TS/TSX se ignoran anclas como href="#content".
      const anchorOnly = isCode && /href=["'`]#[a-z-]+/.test(line) && !/#[0-9a-fA-F]{6}\b/.test(line);
      if (COLOR.test(line) && !anchorOnly)
        problems.push(`${relative}:${index + 1} color fuera de los tokens: ${line.trim()}`);
    });
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Tokens: sin colores sueltos.');
