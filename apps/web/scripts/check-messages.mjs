// Revisa los mensajes: mismas llaves en es y en, sin valores vacíos ni rayas
// largas. Uso: pnpm --filter @dental/web lint
import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Raya larga (U+2014), escrita por código para que este archivo no la contenga.
const EM_DASH = String.fromCharCode(0x2014);
const DIR = path.resolve(import.meta.dirname, '../messages');
const flat = (object, prefix = '') =>
  Object.entries(object).flatMap(([key, value]) =>
    value && typeof value === 'object' ? flat(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value]],
  );

const load = async (name) => new Map(flat(JSON.parse(await readFile(path.join(DIR, name), 'utf8'))));
const es = await load('es.json');
const en = await load('en.json');

const problems = [];
for (const key of es.keys()) if (!en.has(key)) problems.push(`en.json: falta ${key}`);
for (const key of en.keys()) if (!es.has(key)) problems.push(`es.json: falta ${key}`);
for (const [name, map] of [
  ['es.json', es],
  ['en.json', en],
]) {
  for (const [key, value] of map) {
    if (value === '') problems.push(`${name}: ${key} está vacío`);
    if (String(value).includes(EM_DASH)) problems.push(`${name}: ${key} tiene raya larga`);
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Mensajes: ${es.size} llaves parejas en es y en, sin rayas largas.`);
