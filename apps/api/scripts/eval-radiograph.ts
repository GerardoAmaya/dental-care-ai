// Banco de pruebas de la radiografía con IA (fase 7, docs/adr/0018). Genera
// panorámicas sintéticas con caries ocultas al azar y mide qué encuentra el
// modelo: ocultas encontradas, superficie correcta y falsas alarmas. Cuesta
// tokens: se corre a mano. Uso:
//   pnpm --filter @dental/api eval:radiograph [casos] [esfuerzo] [easy|hard] [carpeta para las imágenes]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Finding } from '@dental/shared';
import { finalProposals, modelOutputSchema } from '../src/dictation/model-output.js';
import { ClaudeModel } from '../src/dictation/language-model.js';
import { INSPECT_SYSTEM, inspectMessage, scoreCaries } from '../src/radiograph/analysis.js';
import { seededRandom, syntheticRadiograph } from '../src/radiograph/synthetic.js';

process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));

const TEETH = [
  11, 12, 13, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28, 31, 32, 33, 34, 35, 36, 37, 38, 41, 42, 43, 44, 45,
  46, 47, 48,
];

// Odontograma al azar con trabajo previo: lo que una boca real suele traer.
function randomChart(seed: number): Finding[] {
  const random = seededRandom(seed * 31 + 7);
  const pick = () => TEETH[Math.floor(random() * TEETH.length)]!;
  const chart = new Map<string, Finding>();
  const add = (finding: Finding) =>
    chart.set(`${finding.tooth}:${finding.scope === 'surface' ? finding.surface : '-'}:${finding.condition}`, finding);
  for (let i = 0; i < 1 + Math.floor(random() * 3); i++) {
    add({
      scope: 'surface',
      tooth: pick(),
      surface: (['occlusal', 'mesial', 'distal'] as const)[Math.floor(random() * 3)]!,
      condition: 'resin',
      status: 'existing',
    });
  }
  if (random() < 0.6) {
    const tooth = pick();
    add({ scope: 'tooth', tooth, condition: 'root_canal', status: 'existing' });
    add({ scope: 'tooth', tooth, condition: 'crown', status: 'existing' });
  }
  if (random() < 0.5) add({ scope: 'tooth', tooth: pick(), condition: 'missing', status: 'existing' });
  // Lo que trae un paciente real: caries ya diagnosticadas y tratamientos
  // planeados (que todavía no se ven en la radiografía).
  for (let i = 0; i < Math.floor(random() * 3); i++) {
    add({
      scope: 'surface',
      tooth: pick(),
      surface: (['occlusal', 'mesial', 'distal'] as const)[Math.floor(random() * 3)]!,
      condition: 'caries',
      status: 'diagnosis',
    });
  }
  if (random() < 0.5) add({ scope: 'tooth', tooth: pick(), condition: 'crown', status: 'planned' });
  if (random() < 0.3) add({ scope: 'tooth', tooth: pick(), condition: 'implant', status: 'existing' });
  // Una pieza con corona o implante no lleva además restauración de superficie.
  const whole = new Set([...chart.values()].filter((f) => f.scope === 'tooth').map((f) => f.tooth));
  return [...chart.values()].filter((f) => f.scope === 'tooth' || !whole.has(f.tooth));
}

async function main() {
  const cases = Number(process.argv[2] ?? 12);
  const effort = (process.argv[3] ?? 'medium') as 'low' | 'medium' | 'high';
  const difficulty = (process.argv[4] ?? 'hard') as 'easy' | 'hard';
  const outDir = process.argv[5];
  if (outDir) mkdirSync(outDir, { recursive: true });
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('Falta ANTHROPIC_API_KEY en .env');
  const model = new ClaudeModel(apiKey, process.env.AI_MODEL ?? 'claude-opus-5-5');
  const totals = { hidden: 0, found: 0, surfaceCorrect: 0, falseAlarms: 0 };
  const times: number[] = [];
  for (let seed = 1; seed <= cases; seed++) {
    const chart = randomChart(seed);
    const { png, hidden } = syntheticRadiograph(chart, seed, difficulty);
    if (outDir) writeFileSync(path.join(outDir, `caso-${seed}.png`), png);
    const started = performance.now();
    let text = '';
    for await (const chunk of model.inspect({
      system: INSPECT_SYSTEM,
      message: inspectMessage(chart, 'es'),
      image: { data: png.toString('base64'), mediaType: 'image/png' },
      effort,
      signal: new AbortController().signal,
    })) {
      text += chunk;
    }
    const seconds = (performance.now() - started) / 1000;
    times.push(seconds);
    const { proposals } = finalProposals(modelOutputSchema.parse(JSON.parse(text)), chart);
    const score = scoreCaries(hidden, proposals, chart);
    for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += score[key];
    const other = proposals.filter((p) => p.finding.condition !== 'caries').length;
    console.log(
      `caso ${seed}: ocultas ${hidden.map((h) => `${h.tooth} ${h.surface}`).join(', ')}; ` +
        `encontradas ${score.found}/${score.hidden}, superficie ${score.surfaceCorrect}, falsas alarmas ${score.falseAlarms}, ` +
        `otras propuestas ${other}, ${seconds.toFixed(1)} s`,
    );
  }
  times.sort((a, b) => a - b);
  const recall = totals.found / Math.max(1, totals.hidden);
  console.log(
    `\nNivel ${difficulty}, esfuerzo ${effort}. Ocultas encontradas ${totals.found}/${totals.hidden} (${(recall * 100).toFixed(0)} %), ` +
      `superficie correcta ${totals.surfaceCorrect}/${totals.found}, falsas alarmas ${totals.falseAlarms} en ${cases} casos, ` +
      `mediana ${times[Math.floor(times.length / 2)]!.toFixed(1)} s.`,
  );
}

await main();
