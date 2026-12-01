import type { LanguageModel, ModelRequest } from './language-model.js';
import type { ModelItem, ModelOutput } from './model-output.js';

// Intérprete por reglas para las pruebas (AI_PROVIDER=fake, prohibido en
// producción). Entiende frases simples en español ("caries oclusal en la 16",
// "se realizó la resina de la 26") y devuelve el mismo JSON que Claude, por
// partes, para que las pruebas recorran el flujo completo sin gastar ni
// depender de la red. No pretende ser bueno: el bueno es Claude.

const CONDITIONS: [RegExp, ModelItem['condition']][] = [
  [/caries/, 'caries'],
  [/resina|obturaci[oó]n|composite/, 'resin'],
  [/sellante/, 'sealant'],
  [/endodoncia|conducto/, 'root_canal'],
  [/corona/, 'crown'],
  [/extracci[oó]n|exodoncia/, 'extraction'],
  [/ausente|falta/, 'missing'],
  [/implante/, 'implant'],
];

const SURFACES: [RegExp, Exclude<ModelItem['surface'], 'none'>][] = [
  [/oclusal|incisal/, 'occlusal'],
  [/mesial/, 'mesial'],
  [/distal/, 'distal'],
  [/vestibular|bucal|labial/, 'buccal'],
  [/lingual|palatin/, 'lingual'],
];

const WHOLE_TOOTH = new Set<ModelItem['condition']>(['root_canal', 'crown', 'extraction', 'missing', 'implant']);

function statusOf(segment: string, condition: ModelItem['condition']): ModelItem['status'] {
  if (/realiz|se hizo|hecha|hecho/.test(segment)) return 'done';
  if (/existente|ya ten[ií]a|tiene una/.test(segment)) return 'existing';
  if (/planific|hay que|requiere|plan/.test(segment)) return 'planned';
  if (condition === 'caries') return 'diagnosis';
  if (condition === 'missing') return 'existing';
  return 'planned';
}

export function interpretByRules(transcript: string): ModelOutput {
  const output: ModelOutput = { findings: [], unrecognized: [] };
  for (const raw of transcript.split(/[.;\n]+/)) {
    const segment = raw.trim();
    if (!segment) continue;
    const lower = segment.toLowerCase();
    const tooth = /\b([1-4][1-8])\b/.exec(lower)?.[1];
    const condition = CONDITIONS.find(([pattern]) => pattern.test(lower))?.[1];
    if (!tooth || !condition) {
      output.unrecognized.push(segment);
      continue;
    }
    const status = statusOf(lower, condition);
    const surfaces = WHOLE_TOOTH.has(condition)
      ? (['none'] as const)
      : SURFACES.filter(([pattern]) => pattern.test(lower)).map(([, surface]) => surface);
    if (surfaces.length === 0) {
      output.unrecognized.push(segment);
      continue;
    }
    for (const surface of surfaces) {
      output.findings.push({ tooth: Number(tooth), surface, condition, status, quote: segment });
    }
  }
  return output;
}

function* inPieces(text: string, size = 24): Generator<string> {
  for (let index = 0; index < text.length; index += size) yield text.slice(index, index + size);
}

export class FakeModel implements LanguageModel {
  async *interpret({ message }: ModelRequest): AsyncGenerator<string> {
    const transcript = /<dictation>\n([\s\S]*)\n<\/dictation>/.exec(message)?.[1] ?? '';
    yield* inPieces(JSON.stringify(interpretByRules(transcript)));
  }

  // No ve imágenes: en las pruebas, una radiografía no produce hallazgos.
  async *inspect(): AsyncGenerator<string> {
    yield JSON.stringify({ findings: [], unrecognized: [] });
  }

  async *draftNote({ system }: ModelRequest): AsyncGenerator<string> {
    const english = system.includes('Write in English');
    yield* inPieces(
      english
        ? 'Draft note (test model). Findings: see the chart. Treatment plan: see the quote.'
        : 'Nota de prueba (modelo de pruebas). Hallazgos: ver el odontograma. Plan de tratamiento: ver el presupuesto.',
    );
  }
}
