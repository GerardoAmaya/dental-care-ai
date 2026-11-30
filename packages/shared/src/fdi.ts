import { z } from 'zod';

// Catálogo FDI (ISO 3950) de la dentición permanente: cuadrante 1 a 4 y
// posición 1 a 8. Es la única lista válida de piezas: la API, la web y la
// salida de la IA se validan contra ella.

export const QUADRANTS = [1, 2, 3, 4] as const;
export const POSITIONS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export type Quadrant = (typeof QUADRANTS)[number];
export type Position = (typeof POSITIONS)[number];

// Las 32 piezas, en el orden en que se leen en el odontograma: arcada
// superior de derecha a izquierda del paciente (18 a 11, 21 a 28) y arcada
// inferior de derecha a izquierda (48 a 41, 31 a 38).
export const TOOTH_NUMBERS: readonly number[] = [
  ...[8, 7, 6, 5, 4, 3, 2, 1].map((p) => 10 + p),
  ...POSITIONS.map((p) => 20 + p),
  ...[8, 7, 6, 5, 4, 3, 2, 1].map((p) => 40 + p),
  ...POSITIONS.map((p) => 30 + p),
];

const TOOTH_SET = new Set(TOOTH_NUMBERS);

export const toothNumberSchema = z
  .number()
  .int()
  .refine((value) => TOOTH_SET.has(value), { message: 'invalid_fdi_tooth' });

export type ToothNumber = z.infer<typeof toothNumberSchema>;

export function quadrantOf(tooth: number): Quadrant {
  return Math.floor(tooth / 10) as Quadrant;
}

export function positionOf(tooth: number): Position {
  return (tooth % 10) as Position;
}

export function isUpper(tooth: number): boolean {
  const quadrant = quadrantOf(tooth);
  return quadrant === 1 || quadrant === 2;
}

// Incisivos y caninos (posiciones 1 a 3) tienen borde incisal; premolares y
// molares tienen cara oclusal.
export function isAnterior(tooth: number): boolean {
  return positionOf(tooth) <= 3;
}

// Cinco superficies por pieza. Se guardan con un código estable; el nombre
// que se muestra depende de la pieza (ver surfaceName).
export const SURFACES = ['occlusal', 'mesial', 'distal', 'buccal', 'lingual'] as const;
export const surfaceSchema = z.enum(SURFACES);
export type Surface = z.infer<typeof surfaceSchema>;

// Nombre clínico de una superficie en una pieza concreta: oclusal o incisal
// según sea posterior o anterior, y lingual o palatino según la arcada. La
// cara externa se llama vestibular en todas.
export type SurfaceName = 'occlusal' | 'incisal' | 'mesial' | 'distal' | 'buccal' | 'lingual' | 'palatal';

export function surfaceName(tooth: number, surface: Surface): SurfaceName {
  if (surface === 'occlusal') return isAnterior(tooth) ? 'incisal' : 'occlusal';
  if (surface === 'lingual') return isUpper(tooth) ? 'palatal' : 'lingual';
  return surface;
}
