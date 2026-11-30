import {
  FINDING_STATUSES,
  findingSchema,
  keyOf,
  keyString,
  SURFACE_CONDITIONS,
  SURFACES,
  TOOTH_CONDITIONS,
  type Finding,
  type Proposal,
} from '@dental/shared';
import { z } from 'zod';

// Lo que el modelo devuelve (salida estructurada). Es plano a propósito: sin
// uniones, para que el esquema JSON sea simple para el modelo. La regla de
// dominio (superficie solo en condiciones de superficie, pieza FDI válida) se
// aplica después con el esquema compartido; lo que no pasa queda como "no
// reconocido" y el doctor lo ve.
export const modelItemSchema = z.object({
  tooth: z.number().int(),
  surface: z.enum([...SURFACES, 'none']),
  condition: z.enum([...SURFACE_CONDITIONS, ...TOOTH_CONDITIONS]),
  status: z.enum(FINDING_STATUSES),
  quote: z.string(),
});
export type ModelItem = z.infer<typeof modelItemSchema>;

export const modelOutputSchema = z.object({
  findings: z.array(modelItemSchema),
  unrecognized: z.array(z.string()),
});
export type ModelOutput = z.infer<typeof modelOutputSchema>;

const MAX_QUOTE = 300;

// Ítem del modelo a hallazgo del dominio, o null si no es válido (pieza fuera
// del catálogo FDI, superficie en una condición de pieza completa, etc.).
export function toFinding(item: ModelItem): Finding | null {
  const candidate =
    item.surface === 'none'
      ? { scope: 'tooth', tooth: item.tooth, condition: item.condition, status: item.status }
      : { scope: 'surface', tooth: item.tooth, surface: item.surface, condition: item.condition, status: item.status };
  const parsed = findingSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

// Compara contra el odontograma actual: nuevo, cambio de estado, o nada (ya
// está igual y no se propone).
export function toProposal(item: ModelItem, current: readonly Finding[]): Proposal | 'invalid' | 'unchanged' {
  const finding = toFinding(item);
  if (!finding) return 'invalid';
  const key = keyString(keyOf(finding));
  const existing = current.find((candidate) => keyString(keyOf(candidate)) === key);
  if (existing?.status === finding.status) return 'unchanged';
  return {
    finding,
    kind: existing ? 'change' : 'new',
    previous: existing?.status ?? null,
    quote: item.quote.slice(0, MAX_QUOTE),
  };
}

// Resultado final: una propuesta por llave (la última gana) y lo que no se
// pudo interpretar, en el orden del dictado.
export function finalProposals(
  output: ModelOutput,
  current: readonly Finding[],
): { proposals: Proposal[]; unrecognized: string[] } {
  const byKey = new Map<string, Proposal>();
  const unrecognized: string[] = [];
  for (const item of output.findings) {
    const proposal = toProposal(item, current);
    if (proposal === 'invalid') unrecognized.push(item.quote.slice(0, MAX_QUOTE));
    else if (proposal !== 'unchanged') {
      const key = keyString(keyOf(proposal.finding));
      byKey.delete(key);
      byKey.set(key, proposal);
    }
  }
  for (const text of output.unrecognized) if (text.trim()) unrecognized.push(text.trim().slice(0, MAX_QUOTE));
  return { proposals: [...byKey.values()], unrecognized };
}

// Lee el JSON del modelo mientras llega y entrega cada objeto completo del
// arreglo "findings" en cuanto se cierra, para mostrarlo en vivo. No intenta
// ser un parser general: el esquema garantiza la forma, y el resultado final
// se vuelve a validar completo al terminar.
export class FindingsScanner {
  private text = '';
  private position = 0;
  private started = false;
  private finished = false;
  private depth = 0;
  private inString = false;
  private escaped = false;
  private objectStart = -1;

  push(chunk: string): unknown[] {
    this.text += chunk;
    const found: unknown[] = [];
    if (!this.started) {
      const match = /"findings"\s*:\s*\[/.exec(this.text);
      if (!match) return found;
      this.started = true;
      this.position = match.index + match[0].length;
    }
    while (!this.finished && this.position < this.text.length) {
      const char = this.text[this.position]!;
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (char === '\\') this.escaped = true;
        else if (char === '"') this.inString = false;
      } else if (char === '"') {
        this.inString = true;
      } else if (char === '{') {
        if (this.depth === 0) this.objectStart = this.position;
        this.depth += 1;
      } else if (char === '}') {
        this.depth -= 1;
        if (this.depth === 0 && this.objectStart >= 0) {
          try {
            found.push(JSON.parse(this.text.slice(this.objectStart, this.position + 1)));
          } catch {
            // Un objeto mal formado no se muestra en vivo; el final lo decide.
          }
          this.objectStart = -1;
        }
      } else if (char === ']' && this.depth === 0) {
        this.finished = true;
      }
      this.position += 1;
    }
    return found;
  }
}

export function keyOfProposal(proposal: Proposal): string {
  return keyString(keyOf(proposal.finding));
}
