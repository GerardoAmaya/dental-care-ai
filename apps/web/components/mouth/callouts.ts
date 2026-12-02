import {
  isPending,
  isUpper,
  positionOf,
  quadrantOf,
  surfaceName,
  type Finding,
  type SurfaceName,
} from '@dental/shared';

// Etiquetas del visor 3D: una por pieza con hallazgos, con lo que tiene y el
// color de su estado (la convención del odontograma).
export type CalloutStatus = 'pending' | 'done' | 'missing';
export type CalloutSide = 'left' | 'right';

export interface CalloutPart {
  condition: Finding['condition'];
  surfaces: SurfaceName[];
}

export interface Callout {
  tooth: number;
  status: CalloutStatus;
  side: CalloutSide;
  parts: CalloutPart[];
}

// Cuántas etiquetas caben por lado sin encimarse; el resto va en la lista.
export const MAX_PER_SIDE = 6;

// Vista de frente: la derecha del paciente (cuadrantes 1 y 4) queda a la
// izquierda de quien mira.
export function sideOf(tooth: number): CalloutSide {
  const quadrant = quadrantOf(tooth);
  return quadrant === 1 || quadrant === 4 ? 'left' : 'right';
}

function statusOf(findings: readonly Finding[]): CalloutStatus {
  if (findings.some((finding) => isPending(finding.status) && finding.condition !== 'missing')) return 'pending';
  if (findings.every((finding) => finding.condition === 'missing')) return 'missing';
  return 'done';
}

// Orden en pantalla: arriba la arcada superior, y en cada arcada de las
// muelas hacia el centro, como se ven de frente.
function displayOrder(a: Callout, b: Callout): number {
  const upper = Number(isUpper(b.tooth)) - Number(isUpper(a.tooth));
  if (upper !== 0) return upper;
  return positionOf(b.tooth) - positionOf(a.tooth);
}

export function buildCallouts(findings: readonly Finding[]): Callout[] {
  const byTooth = new Map<number, Finding[]>();
  for (const finding of findings) byTooth.set(finding.tooth, [...(byTooth.get(finding.tooth) ?? []), finding]);
  const callouts: Callout[] = [];
  for (const [tooth, own] of byTooth) {
    // Una misma condición en varias caras va junta: "caries mesial y distal".
    const parts = new Map<string, CalloutPart>();
    for (const finding of own) {
      const part = parts.get(finding.condition) ?? { condition: finding.condition, surfaces: [] };
      if (finding.scope === 'surface') part.surfaces.push(surfaceName(tooth, finding.surface));
      parts.set(finding.condition, part);
    }
    // Con implante, "ausente" sobra: el implante ya dice que falta la pieza.
    if (parts.has('implant')) parts.delete('missing');
    callouts.push({ tooth, status: statusOf(own), side: sideOf(tooth), parts: [...parts.values()] });
  }
  return callouts.sort(displayOrder);
}

const PRIORITY: Record<CalloutStatus, number> = { pending: 0, done: 1, missing: 2 };

// Qué piezas llevan etiqueta junto a la boca: primero la seleccionada y luego
// las pendientes, hasta MAX_PER_SIDE por lado.
export function pickShown(callouts: readonly Callout[], selected: number | null): Set<number> {
  const shown = new Set<number>();
  for (const side of ['left', 'right'] as const) {
    const ranked = callouts
      .filter((callout) => callout.side === side)
      .sort(
        (a, b) =>
          Number(b.tooth === selected) - Number(a.tooth === selected) ||
          PRIORITY[a.status] - PRIORITY[b.status] ||
          displayOrder(a, b),
      );
    for (const callout of ranked.slice(0, MAX_PER_SIDE)) shown.add(callout.tooth);
  }
  return shown;
}
