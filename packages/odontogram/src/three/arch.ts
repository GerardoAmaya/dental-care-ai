import { isUpper, positionOf, quadrantOf, type Finding, type Surface } from '@dental/shared';

// Geometría del visor 3D (docs/adr/0014), sin three.js: datos puros que el
// componente convierte en mallas. Unidades: milímetros aproximados.

export type ToothType = 'central' | 'lateral' | 'canine' | 'premolar' | 'molar';

export function toothType(tooth: number): ToothType {
  const position = positionOf(tooth);
  if (position === 1) return 'central';
  if (position === 2) return 'lateral';
  if (position === 3) return 'canine';
  if (position <= 5) return 'premolar';
  return 'molar';
}

// Ancho mesiodistal, alto de la corona y profundidad vestibulolingual.
export const CROWN_SIZE: Record<ToothType, { width: number; height: number; depth: number }> = {
  central: { width: 8.5, height: 10, depth: 7 },
  lateral: { width: 6.5, height: 9, depth: 6 },
  canine: { width: 7.5, height: 10, depth: 8 },
  premolar: { width: 7, height: 8, depth: 9 },
  molar: { width: 10, height: 7, depth: 10.5 },
};

export const ROOT_LENGTH: Record<ToothType, number> = { central: 13, lateral: 13, canine: 17, premolar: 14, molar: 13 };

export type Vec3 = [number, number, number];

export interface ToothPlacement {
  tooth: number;
  type: ToothType;
  position: Vec3;
  // Ejes del diente en el mundo: hacia la línea media, hacia el plano de
  // mordida y hacia afuera de la boca.
  mesial: Vec3;
  occlusal: Vec3;
  buccal: Vec3;
}

const GAP_BETWEEN_TEETH = 0.4;
// Cada arcada es una parábola z = -k·x² (más profunda que ancha, como una
// arcada real). La inferior es un poco más angosta. opening separa las
// líneas de encía: con la corona más alta (10 mm) quedan 1 mm de mordida
// abierta en los incisivos y más en los molares, y se ven las caras oclusales.
const ARCH = { upperK: 0.075, lowerK: 0.085, opening: 28 };

function normalize([x, y, z]: Vec3): Vec3 {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

// x de la parábola a una longitud de arco dada desde la línea media
// (integración numérica: la parábola no tiene inversa cerrada simple).
function xAtArcLength(k: number, arc: number): number {
  const step = 0.02;
  let x = 0;
  let length = 0;
  while (length < arc) {
    const slope = 2 * k * (x + step / 2);
    length += step * Math.sqrt(1 + slope * slope);
    x += step;
  }
  return x;
}

// Ubica las 32 piezas por longitud de arco real (ancho de cada corona más un
// espacio). El frente de la boca mira hacia +z (la cámara); la derecha del
// paciente queda a la izquierda de la pantalla, como en el odontograma 2D.
export function placeTeeth(): ToothPlacement[] {
  const placements: ToothPlacement[] = [];
  for (const quadrant of [1, 2, 3, 4] as const) {
    const upper = quadrant <= 2;
    const k = upper ? ARCH.upperK : ARCH.lowerK;
    const side = quadrant === 1 || quadrant === 4 ? -1 : 1;
    let distance = 0;
    for (let index = 1; index <= 8; index++) {
      const tooth = quadrant * 10 + index;
      const type = toothType(tooth);
      const width = CROWN_SIZE[type].width;
      const along = distance + width / 2;
      distance += width + GAP_BETWEEN_TEETH;
      const ax = xAtArcLength(k, along);
      const slope = 2 * k * ax;
      const position: Vec3 = [side * ax, upper ? ARCH.opening / 2 : -ARCH.opening / 2, -k * ax * ax];
      // Hacia la línea media: contra la tangente que se aleja del centro.
      const mesial = normalize([-side, 0, slope]);
      // Hacia afuera de la boca: normal de la parábola del lado convexo.
      const buccal = normalize([side * slope, 0, 1]);
      placements.push({ tooth, type, position, mesial, occlusal: upper ? [0, -1, 0] : [0, 1, 0], buccal });
    }
  }
  return placements;
}

// Las seis caras de la caja de la corona (orden de BoxGeometry de three.js:
// +x, -x, +y, -y, +z, -z) en el sistema local donde +x es mesial, +y oclusal y
// +z vestibular. La cara -y mira a la raíz y no es una superficie clínica.
export const BOX_FACES: readonly (Surface | 'cervical')[] = [
  'mesial',
  'distal',
  'occlusal',
  'cervical',
  'buccal',
  'lingual',
];

// Base ortonormal (x mesial, y oclusal, z vestibular). Si la orientación de la
// pieza deja la base con la mano cambiada, se invierte el eje x para que sea
// una rotación pura, y `mirrored` avisa que mesial y distal quedan al revés.
export function basis(placement: ToothPlacement): { x: Vec3; y: Vec3; z: Vec3; mirrored: boolean } {
  const x = placement.mesial;
  const y = placement.occlusal;
  const z = placement.buccal;
  const cross: Vec3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const handed = cross[0] * z[0] + cross[1] * z[1] + cross[2] * z[2] > 0;
  return handed ? { x, y, z, mirrored: false } : { x: [-x[0], -x[1], -x[2]], y, z, mirrored: true };
}

export type MouthView = 'clinical' | 'today' | 'after';

// Hallazgos según la vista:
// - clinical: tal cual, con los colores de estado (rojo pendiente, azul hecho).
// - today: la boca como está hoy; lo planeado no existe todavía.
// - after: la boca como quedaría con el plan terminado.
export function findingsForView(findings: readonly Finding[], view: MouthView): Finding[] {
  if (view === 'clinical') return [...findings];
  if (view === 'today') return findings.filter((finding) => finding.status !== 'planned');
  const after: Finding[] = [];
  for (const finding of findings) {
    if (finding.status === 'done' || finding.status === 'existing') {
      after.push(finding);
      continue;
    }
    if (finding.scope === 'surface') {
      // Una caries diagnosticada termina como resina.
      after.push({
        ...finding,
        condition: finding.condition === 'caries' ? 'resin' : finding.condition,
        status: 'done',
      });
    } else if (finding.condition === 'extraction') {
      after.push({ scope: 'tooth', tooth: finding.tooth, condition: 'missing', status: 'done' });
    } else {
      after.push({ ...finding, status: 'done' });
    }
  }
  // Un implante hecho reemplaza a la pieza ausente.
  const implanted = new Set(after.filter((f) => f.scope === 'tooth' && f.condition === 'implant').map((f) => f.tooth));
  return after.filter((f) => !(f.scope === 'tooth' && f.condition === 'missing' && implanted.has(f.tooth)));
}

export { isUpper, quadrantOf };
