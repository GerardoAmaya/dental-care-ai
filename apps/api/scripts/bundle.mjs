// Empaqueta la API compilada (dist/) en dos archivos para producción (ADR
// 0020). En Cloud Run cada archivo que Node lee al arrancar una instancia nueva
// cuesta mucho más que en local: con ~2,300 archivos la API tardaba ~19 s en
// quedar lista. Empaquetada lee unas decenas.
//
// - Se empaqueta dist/ (salida de tsc), no src/: tsc ya escribió la metadata
//   de los decoradores que la inyección de dependencias de Nest necesita, y
//   esbuild no sabe emitirla.
// - Quedan fuera del paquete los módulos que OpenTelemetry tiene que parchear
//   al cargarse (express, pg), los nativos (.node) y los opcionales de Nest que
//   la API no usa. Lo que esos módulos necesitan se copia con @vercel/nft.
//
// Uso: node scripts/bundle.mjs [raíz con node_modules]
// Escribe <raíz>/bundle: el paquete debe quedar dentro de la raíz para que los
// módulos externos se resuelvan desde ahí.
import { cpSync, lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { nodeFileTrace } from '@vercel/nft';
import { build } from 'esbuild';

const apiDir = path.resolve(import.meta.dirname, '..');
// Donde están los node_modules de producción (en Docker, la salida de pnpm
// deploy); por defecto, la propia API.
const root = path.resolve(process.argv[2] ?? apiDir);
const out = path.join(root, 'bundle');

const EXTERNAL = [
  // OpenTelemetry los parchea con ganchos de require: empaquetados, no habría
  // trazas de Express ni de PostgreSQL.
  'express',
  'pg',
  'pg-native',
  // Módulos nativos.
  '@node-rs/argon2',
  '@resvg/resvg-js',
  // Opcionales que Nest y otros intentan cargar solo si existen.
  '@nestjs/microservices',
  '@nestjs/microservices/*',
  '@nestjs/websockets',
  '@nestjs/websockets/*',
  'class-validator',
  'class-transformer',
  'class-transformer/*',
  '@fastify/*',
];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const result = await build({
  entryPoints: {
    main: path.join(apiDir, 'dist/main.js'),
    instrumentation: path.join(apiDir, 'dist/instrumentation.js'),
  },
  outdir: out,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // Nest y los logs usan los nombres de las clases.
  keepNames: true,
  sourcemap: false,
  external: EXTERNAL,
  absWorkingDir: root,
  nodePaths: [path.join(root, 'node_modules')],
  metafile: true,
  logLevel: 'warning',
  // Los paquetes CommonJS empaquetados en ESM todavía llaman a require.
  banner: {
    js: [
      "import { createRequire as __createRequire } from 'node:module';",
      "import { fileURLToPath as __fileURLToPath } from 'node:url';",
      "import { dirname as __pathDirname } from 'node:path';",
      'const require = __createRequire(import.meta.url);',
      'const __filename = __fileURLToPath(import.meta.url);',
      'const __dirname = __pathDirname(__filename);',
    ].join('\n'),
  },
});
// Qué pesa cada módulo, fuera de la imagen (esbuild.github.io/analyze).
writeFileSync(path.join(root, 'bundle-meta.json'), JSON.stringify(result.metafile));

// Copia solo los archivos de node_modules que los externos necesitan,
// respetando los enlaces simbólicos de pnpm.
const { fileList } = await nodeFileTrace([path.join(out, 'main.mjs'), path.join(out, 'instrumentation.mjs')], {
  base: root,
  processCwd: root,
});
let copied = 0;
for (const file of [...fileList].sort()) {
  if (!file.startsWith('node_modules/')) continue;
  const from = path.join(root, file);
  const to = path.join(out, file);
  mkdirSync(path.dirname(to), { recursive: true });
  const stat = lstatSync(from);
  if (stat.isSymbolicLink()) {
    rmSync(to, { force: true });
    symlinkSync(readlinkSync(from), to);
  } else if (stat.isFile()) {
    cpSync(from, to);
    copied += 1;
  }
}
console.log(
  `Paquete en ${path.relative(process.cwd(), out)}: main.mjs, instrumentation.mjs y ${copied} archivos de node_modules.`,
);
