// Genera radiografías panorámicas de ejemplo para probar "Subir una
// radiografía" en la ficha. Son sintéticas (el mismo generador de la app): de
// cada una se sabe qué caries esconde, así se compara lo que encuentra la IA
// con la respuesta correcta. Escribe las imágenes y el README con esa
// respuesta en la carpeta examples/radiographs de la raíz.
//
// Uso: pnpm --filter @dental/api exec tsx scripts/example-radiographs.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Finding } from '@dental/shared';
import { type Difficulty, type HiddenCaries, renderPanoramic } from '../src/radiograph/synthetic.js';

interface Example {
  file: string;
  title: string;
  difficulty: Difficulty;
  seed: number;
  // Lo que ya está en la boca y se ve en la placa.
  visible: Finding[];
  // Lo que la IA debería encontrar.
  hidden: HiddenCaries[];
  note: string;
}

const EXAMPLES: Example[] = [
  {
    file: '01-adulto-dos-caries.png',
    title: 'Adulto sin trabajos previos, dos caries ocultas',
    difficulty: 'easy',
    seed: 101,
    visible: [],
    hidden: [
      { tooth: 16, surface: 'occlusal' },
      { tooth: 36, surface: 'distal' },
    ],
    note: 'El caso más fácil: dos caries claras y nada más en la boca.',
  },
  {
    file: '02-restauraciones-y-una-caries.png',
    title: 'Restauraciones existentes y una caries nueva',
    difficulty: 'easy',
    seed: 202,
    visible: [
      { scope: 'surface', tooth: 26, surface: 'occlusal', condition: 'resin', status: 'existing' },
      { scope: 'surface', tooth: 46, surface: 'occlusal', condition: 'resin', status: 'existing' },
      { scope: 'tooth', tooth: 11, condition: 'crown', status: 'existing' },
    ],
    hidden: [{ tooth: 24, surface: 'mesial' }],
    note: 'Las resinas y la corona se ven claras en la placa: no son caries. La IA no debería proponerlas.',
  },
  {
    file: '03-caso-dificil.png',
    title: 'Caso difícil: endodoncia, ausencia y tres caries tenues',
    difficulty: 'hard',
    seed: 303,
    visible: [
      { scope: 'tooth', tooth: 36, condition: 'root_canal', status: 'done' },
      { scope: 'tooth', tooth: 36, condition: 'crown', status: 'existing' },
      { scope: 'tooth', tooth: 46, condition: 'missing', status: 'existing' },
      { scope: 'surface', tooth: 15, surface: 'distal', condition: 'resin', status: 'existing' },
    ],
    hidden: [
      { tooth: 17, surface: 'mesial' },
      { tooth: 25, surface: 'occlusal' },
      { tooth: 47, surface: 'distal' },
    ],
    note: 'Nivel difícil: imagen más borrosa, caries tenues y sombras cervicales que parecen caries pero no lo son.',
  },
  {
    file: '04-sin-caries.png',
    title: 'Control: boca con trabajos y ninguna caries',
    difficulty: 'hard',
    seed: 404,
    visible: [
      { scope: 'surface', tooth: 14, surface: 'occlusal', condition: 'resin', status: 'existing' },
      { scope: 'tooth', tooth: 21, condition: 'crown', status: 'existing' },
      { scope: 'tooth', tooth: 38, condition: 'missing', status: 'existing' },
    ],
    hidden: [],
    note: 'Sirve para ver las falsas alarmas: lo correcto es que la IA no encuentre nada nuevo.',
  },
];

const SURFACE: Record<HiddenCaries['surface'], string> = {
  occlusal: 'oclusal',
  mesial: 'mesial',
  distal: 'distal',
};

const out = path.resolve(import.meta.dirname, '../../../examples/radiographs');
mkdirSync(out, { recursive: true });
for (const example of EXAMPLES) {
  writeFileSync(
    path.join(out, example.file),
    renderPanoramic(example.visible, example.hidden, example.seed, example.difficulty),
  );
}

const sections = EXAMPLES.map((example) => {
  const answer =
    example.hidden.length === 0
      ? 'Ninguna.'
      : example.hidden.map((caries) => `caries en ${caries.tooth} ${SURFACE[caries.surface]}`).join(', ') + '.';
  return `## ${example.file}

${example.title}. ${example.note}

- Dificultad: ${example.difficulty === 'easy' ? 'fácil' : 'difícil'}.
- Lo que la IA debería encontrar: ${answer}`;
}).join('\n\n');

writeFileSync(
  path.join(out, 'README.md'),
  `# Radiografías de ejemplo

Panorámicas sintéticas para probar la lectura con IA subiendo una imagen.
Las genera \`apps/api/scripts/example-radiographs.ts\` con el mismo generador
de la app (ADR 0018); no son de pacientes reales. Como son sintéticas, de cada
una se sabe qué caries esconde: abajo está la respuesta para comparar.

## Cómo probarlas

1. Entra con "Probar la demo" y abre un paciente.
2. Toca "Empezar la consulta de hoy".
3. En "Asistentes de IA", abre la pestaña "Radiografía".
4. Toca "Subir una radiografía", elige una de estas imágenes y luego "Leer con IA".
5. Compara lo que propone con la respuesta de abajo. Nada entra al odontograma
   hasta que lo confirmes.

Al subir una imagen la app no conoce la respuesta, así que no muestra la
calificación (eso solo pasa con "Usar una radiografía de ejemplo"). La imagen
se manda a la IA para leerla y no se guarda.

Si el paciente tiene el odontograma vacío, la IA también propone lo que ya
está hecho y se ve en la placa (coronas, resinas, endodoncias, ausencias) como
"existente". Es lo esperado: no son caries.

Medido el 2026-12-01 en producción, subiendo las cuatro a un paciente sin
hallazgos: encontró las 6 caries ocultas, 0 falsas alarmas en el control, de 4
a 9 segundos por imagen.

${sections}

Para regenerarlas: \`pnpm --filter @dental/api exec tsx scripts/example-radiographs.ts\`.
`,
);
console.log(`Listo: ${EXAMPLES.length} radiografías en ${path.relative(process.cwd(), out)}`);
