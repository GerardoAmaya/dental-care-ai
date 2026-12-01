// Genera la panorámica sintética de la portada: los mismos hallazgos que la
// consulta dictada de ejemplo, más una caries oculta en 26 distal que la IA
// "encuentra" en la animación. Imprime el recuadro de la 26 para la web.
//
// Uso: pnpm --filter @dental/api exec tsx scripts/landing-panoramic.ts <salida.png>
import { writeFileSync } from 'node:fs';
import type { Finding } from '@dental/shared';
import { crownBox, renderPanoramic, visibleFindings } from '../src/radiograph/synthetic.js';

const FINDINGS: Finding[] = [
  { scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries', status: 'diagnosis' },
  { scope: 'surface', tooth: 24, surface: 'mesial', condition: 'caries', status: 'diagnosis' },
  { scope: 'surface', tooth: 21, surface: 'mesial', condition: 'resin', status: 'existing' },
  { scope: 'tooth', tooth: 46, condition: 'missing', status: 'existing' },
];

const out = process.argv[2];
if (!out) throw new Error('Falta la ruta de salida.');
writeFileSync(out, renderPanoramic(visibleFindings(FINDINGS), [{ tooth: 26, surface: 'distal' }], 26, 'easy'));
console.log(JSON.stringify(crownBox(26)));
