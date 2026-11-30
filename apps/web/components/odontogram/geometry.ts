import { isUpper, quadrantOf, type Surface } from '@dental/shared';

// Geometría del odontograma mirando al paciente de frente. Dos disposiciones:
// - wide: dos filas de 16 piezas (arcada superior 18 a 28, inferior 48 a 38).
// - compact: cuatro filas de 8, una por cuadrante, para pantallas angostas.
export const CELL = 34;
export const GAP = 5;
export const INNER = 13;
const MIDLINE = 14;
const LABEL = 16;
const ARCH_GAP = 26;
const ROW_GAP = 10;

interface Row {
  teeth: number[];
  y: number;
  // Número de pieza arriba en la arcada superior y abajo en la inferior.
  labelAbove: boolean;
}

export interface Layout {
  rows: Row[];
  width: number;
  height: number;
  // Línea media: x de la división entre derecha e izquierda del paciente.
  midlineX: number | null;
}

const Q1 = [18, 17, 16, 15, 14, 13, 12, 11];
const Q2 = [21, 22, 23, 24, 25, 26, 27, 28];
const Q4 = [48, 47, 46, 45, 44, 43, 42, 41];
const Q3 = [31, 32, 33, 34, 35, 36, 37, 38];

export const WIDE: Layout = {
  rows: [
    { teeth: [...Q1, ...Q2], y: LABEL, labelAbove: true },
    { teeth: [...Q4, ...Q3], y: LABEL + CELL + ARCH_GAP, labelAbove: false },
  ],
  width: 16 * CELL + 15 * GAP + MIDLINE,
  height: LABEL + CELL + ARCH_GAP + CELL + LABEL,
  midlineX: 8 * CELL + 7 * GAP + (GAP + MIDLINE) / 2,
};

const compactRowHeight = LABEL + CELL;
export const COMPACT: Layout = {
  rows: [
    { teeth: Q1, y: LABEL, labelAbove: true },
    { teeth: Q2, y: compactRowHeight + ROW_GAP + LABEL, labelAbove: true },
    { teeth: Q4, y: 2 * compactRowHeight + ROW_GAP + ARCH_GAP, labelAbove: false },
    { teeth: Q3, y: 3 * compactRowHeight + 2 * ROW_GAP + ARCH_GAP, labelAbove: false },
  ],
  width: 8 * CELL + 7 * GAP,
  height: 4 * compactRowHeight + 2 * ROW_GAP + ARCH_GAP,
  midlineX: null,
};

export function toothOrigin(layout: Layout, tooth: number): { x: number; y: number } {
  for (const row of layout.rows) {
    const index = row.teeth.indexOf(tooth);
    if (index === -1) continue;
    const afterMidline = row.teeth.length === 16 && index >= 8;
    return { x: index * (CELL + GAP) + (afterMidline ? MIDLINE : 0), y: row.y };
  }
  throw new Error(`Pieza fuera del odontograma: ${tooth}`);
}

export function labelY(layout: Layout, tooth: number): number {
  const row = layout.rows.find((candidate) => candidate.teeth.includes(tooth));
  return row!.labelAbove ? row!.y - 5 : row!.y + CELL + 12;
}

type Point = [number, number];

// Polígono de cada superficie dentro de la celda. Vestibular mira hacia afuera
// de la boca (arriba en la arcada superior, abajo en la inferior). Mesial mira
// a la línea media: a la derecha en los cuadrantes 1 y 4, a la izquierda en 2 y 3.
export function surfacePolygon(tooth: number, surface: Surface): Point[] {
  const a = (CELL - INNER) / 2;
  const b = a + INNER;
  const top: Point[] = [
    [0, 0],
    [CELL, 0],
    [b, a],
    [a, a],
  ];
  const bottom: Point[] = [
    [a, b],
    [b, b],
    [CELL, CELL],
    [0, CELL],
  ];
  const left: Point[] = [
    [0, 0],
    [a, a],
    [a, b],
    [0, CELL],
  ];
  const right: Point[] = [
    [b, a],
    [CELL, 0],
    [CELL, CELL],
    [b, b],
  ];
  const center: Point[] = [
    [a, a],
    [b, a],
    [b, b],
    [a, b],
  ];
  const upper = isUpper(tooth);
  const quadrant = quadrantOf(tooth);
  const mesialRight = quadrant === 1 || quadrant === 4;
  switch (surface) {
    case 'occlusal':
      return center;
    case 'buccal':
      return upper ? top : bottom;
    case 'lingual':
      return upper ? bottom : top;
    case 'mesial':
      return mesialRight ? right : left;
    case 'distal':
      return mesialRight ? left : right;
  }
}

export function points(origin: { x: number; y: number }, polygon: Point[]): string {
  return polygon.map(([px, py]) => `${origin.x + px},${origin.y + py}`).join(' ');
}
