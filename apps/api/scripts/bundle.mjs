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
import { createRequire } from 'node:module';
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

// OpenTelemetry solo parchea lo que se carga con require: un `import` de ESM no
// pasa por sus ganchos, y Nest importa express así. Este plugin cambia ese
// import por un require (que sí pasa por los ganchos) con las mismas
// exportaciones; sin él no hay trazas de rutas ni de middleware.
const REQUIRED_AT_RUNTIME = ['express'];
const requireFromRoot = createRequire(path.join(root, 'package.json'));
const loadThroughRequire = {
  name: 'load-through-require',
  setup(build) {
    const filter = new RegExp(`^(${REQUIRED_AT_RUNTIME.join('|')})$`);
    build.onResolve({ filter }, (args) =>
      args.kind === 'require-call'
        ? { path: args.path, external: true }
        : { path: args.path, namespace: 'load-through-require' },
    );
    build.onLoad({ filter: /.*/, namespace: 'load-through-require' }, (args) => {
      const names = Object.keys(requireFromRoot(args.path)).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));
      const lines = [`const loaded = require(${JSON.stringify(args.path)});`, 'export default loaded;'];
      for (const name of names) lines.push(`const _${name} = loaded[${JSON.stringify(name)}];`);
      lines.push(`export { ${names.map((name) => `_${name} as ${name}`).join(', ')} };`);
      return { contents: lines.join('\n'), loader: 'js', resolveDir: root };
    });
  },
};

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
  external: EXTERNAL.filter((name) => !REQUIRED_AT_RUNTIME.includes(name)),
  plugins: [loadThroughRequire],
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
// Lo que carga el plugin de arriba no lo ve nft: se le pasa directo.
const runtimeEntries = REQUIRED_AT_RUNTIME.map((name) => requireFromRoot.resolve(name));
const { fileList } = await nodeFileTrace(
  [path.join(out, 'main.mjs'), path.join(out, 'instrumentation.mjs'), ...runtimeEntries],
  {
    base: root,
    processCwd: root,
  },
);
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
// El enlace de pnpm (node_modules/<nombre>) de lo que carga el plugin: nft
// copió los archivos reales, no el enlace por el que Node los encuentra.
for (const name of REQUIRED_AT_RUNTIME) {
  const link = path.join('node_modules', name);
  const to = path.join(out, link);
  if (lstatSync(path.join(root, link)).isSymbolicLink()) {
    mkdirSync(path.dirname(to), { recursive: true });
    rmSync(to, { force: true });
    symlinkSync(readlinkSync(path.join(root, link)), to);
  }
}
console.log(
  `Paquete en ${path.relative(process.cwd(), out)}: main.mjs, instrumentation.mjs y ${copied} archivos de node_modules.`,
);
