import { Resvg } from '@resvg/resvg-js';
import { type Finding } from '@dental/shared';

// Radiografía panorámica sintética (fase 7, docs/adr/0018). Se dibuja desde el
// odontograma, más caries "ocultas" al azar que no están en él: es el banco de
// pruebas para medir qué tanto encuentra la IA. No pretende ser realista al
// detalle, sino tener las señales que un dentista busca en una panorámica:
// zonas radiolúcidas (oscuras) en la corona, restauraciones y coronas
// radiopacas (blancas), conductos obturados, implantes y piezas ausentes.

export type HiddenCaries = { tooth: number; surface: 'occlusal' | 'mesial' | 'distal' };

// easy: caries claras y sin distractores. hard: caries pequeñas y de poco
// contraste, más desenfoque y "burnout cervical" (zonas oscuras normales junto
// al cuello del diente, la causa clásica de falsos positivos).
export type Difficulty = 'easy' | 'hard';

export interface SyntheticRadiograph {
  png: Buffer;
  hidden: HiddenCaries[];
}

const WIDTH = 1600;
const HEIGHT = 820;
const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

// Generador pseudoaleatorio con semilla (mulberry32): el mismo caso se puede
// reproducir en la evaluación.
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function widthOf(tooth: number): number {
  const position = tooth % 10;
  if (position >= 6) return 92;
  if (position >= 4) return 70;
  if (position === 3) return 66;
  return position === 1 ? 64 : 56;
}

// Dígitos 1 a 8 como trazos (en el contenedor no hay fuentes instaladas).
const DIGITS: Record<string, string> = {
  '1': 'M3 1 L5 0 L5 10',
  '2': 'M0 2 Q2 -1 5 1 Q7 4 0 10 L7 10',
  '3': 'M0 1 L6 1 L3 4 Q8 5 6 8.5 Q3 11 0 9',
  '4': 'M5 10 L5 0 L0 7 L7 7',
  '5': 'M6 0 L1 0 L0.5 4 Q6 3 6.5 7 Q5 11 0 9.5',
  '6': 'M6 0.5 Q1 0 0.5 6 Q1 10 3.5 10 Q6.5 10 6.5 7 Q6 4 3.5 4.5 Q1 5 0.5 6.5',
  '7': 'M0 0 L7 0 L2.5 10',
  '8': 'M3.5 0 Q0.5 0 0.8 2.5 Q1.5 4.8 3.5 5 Q6.5 5.5 6.5 7.8 Q6 10 3.5 10 Q0.5 10 0.6 7.7 Q1 5.4 3.5 5 Q6 4.6 6.2 2.5 Q6.3 0 3.5 0',
};

function number(value: number, x: number, y: number): string {
  const text = String(value);
  return [...text]
    .map(
      (digit, index) =>
        `<path d="${DIGITS[digit]}" transform="translate(${x - 9 + index * 10} ${y}) scale(1.3)" fill="none" stroke="#9a9a9a" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('');
}

interface Placed {
  tooth: number;
  x: number;
  width: number;
  upper: boolean;
  // y del plano de mordida (borde oclusal de la corona).
  bite: number;
}

function place(): Placed[] {
  const placed: Placed[] = [];
  for (const [row, upper] of [
    [UPPER, true],
    [LOWER, false],
  ] as const) {
    const total = row.reduce((sum, tooth) => sum + widthOf(tooth) + 6, 0);
    let x = (WIDTH - total) / 2;
    for (const tooth of row) {
      const width = widthOf(tooth);
      const center = x + width / 2;
      // Sonrisa: el plano de mordida sube hacia los lados, como en una
      // panorámica real.
      const curve = ((center - WIDTH / 2) / (WIDTH / 2)) ** 2 * 60;
      placed.push({ tooth, x, width, upper, bite: upper ? 400 - curve : 428 - curve });
      x += width + 6;
    }
  }
  return placed;
}

function toothSvg(
  p: Placed,
  findings: readonly Finding[],
  hidden: readonly HiddenCaries[],
  random: () => number,
  difficulty: Difficulty,
): string {
  const own = findings.filter((finding) => finding.tooth === p.tooth);
  const has = (condition: Finding['condition']) => own.some((finding) => finding.condition === condition);
  const implant = has('implant');
  if (has('missing') && !implant) return '';
  const crownHeight = p.tooth % 10 >= 6 ? 74 : 86;
  const rootLength = p.tooth % 10 === 3 ? 190 : 160;
  const dir = p.upper ? -1 : 1;
  // Corona: del plano de mordida hacia afuera.
  const crownTop = p.upper ? p.bite - crownHeight : p.bite;
  const cervical = p.upper ? crownTop : crownTop + crownHeight;
  const midX = p.x + p.width / 2;
  // Mesial: el lado hacia la línea media.
  const mesialLeft = midX > WIDTH / 2;
  const parts: string[] = [];
  const jitter = () => (random() - 0.5) * 6;

  if (implant) {
    const top = p.upper ? cervical - rootLength * 0.85 : cervical;
    parts.push(
      `<rect x="${midX - 13}" y="${top}" width="26" height="${rootLength * 0.85}" rx="6" fill="#f2f2f2"/>`,
      ...Array.from({ length: 9 }, (_, i) => {
        const y = top + 10 + i * ((rootLength * 0.85 - 20) / 8);
        return `<line x1="${midX - 17}" y1="${y}" x2="${midX + 17}" y2="${y + 4}" stroke="#ffffff" stroke-width="3"/>`;
      }),
      `<rect x="${p.x + 6}" y="${crownTop}" width="${p.width - 12}" height="${crownHeight}" rx="16" fill="#f4f4f4"/>`,
    );
    return parts.join('');
  }

  // Raíces: una o dos según la pieza, más oscuras que la corona.
  const roots = p.tooth % 10 >= 6 ? 2 : 1;
  for (let r = 0; r < roots; r++) {
    const rx = roots === 1 ? midX : p.x + p.width * (r === 0 ? 0.3 : 0.7);
    const tip = cervical + dir * (rootLength + jitter() * 3);
    const half = roots === 1 ? p.width * 0.28 : p.width * 0.17;
    parts.push(
      `<path d="M${rx - half} ${cervical} Q${rx - half * 0.7} ${(cervical + tip) / 2} ${rx} ${tip} Q${rx + half * 0.7} ${(cervical + tip) / 2} ${rx + half} ${cervical} Z" fill="#8c8c8c"/>`,
    );
    // Conducto: oscuro; obturado (endodoncia), blanco.
    parts.push(
      `<line x1="${rx}" y1="${cervical}" x2="${rx}" y2="${tip - dir * 14}" stroke="${has('root_canal') ? '#fafafa' : '#4a4a4a'}" stroke-width="${has('root_canal') ? 5 : 3}" stroke-linecap="round"/>`,
    );
  }

  // Corona: esmalte claro con cámara pulpar más oscura.
  parts.push(
    `<rect x="${p.x + 4}" y="${crownTop}" width="${p.width - 8}" height="${crownHeight}" rx="${p.width * 0.22}" fill="#c9c9c9"/>`,
    // Cámara pulpar: pequeña, tenue y junto al cuello, como en una panorámica
    // real (oscura y al centro se confundiría con una caries).
    `<ellipse cx="${midX}" cy="${cervical - dir * crownHeight * 0.12}" rx="${p.width * 0.12}" ry="${crownHeight * 0.08}" fill="#a8a8a8"/>`,
  );

  const surfaceSpot = (surface: 'occlusal' | 'mesial' | 'distal', fill: string, size: number) => {
    const edgeY = p.upper ? crownTop + crownHeight : crownTop;
    if (surface === 'occlusal') {
      // Hacia adentro de la corona desde el borde de mordida.
      return `<ellipse cx="${midX + jitter()}" cy="${edgeY + dir * 14}" rx="${size * 1.3}" ry="${size * 0.75}" fill="${fill}"/>`;
    }
    const toMesial = (surface === 'mesial') === mesialLeft;
    const sideX = toMesial ? p.x + 10 : p.x + p.width - 10;
    return `<ellipse cx="${sideX}" cy="${crownTop + crownHeight * 0.45 + jitter()}" rx="${size * 0.7}" ry="${size * 1.1}" fill="${fill}"/>`;
  };

  // Restauraciones (radiopacas) y caries registradas.
  for (const finding of own) {
    if (finding.scope !== 'surface') continue;
    if (finding.surface !== 'occlusal' && finding.surface !== 'mesial' && finding.surface !== 'distal') continue;
    if (finding.condition === 'resin' || finding.condition === 'sealant') {
      parts.push(surfaceSpot(finding.surface, '#fbfbfb', finding.condition === 'sealant' ? 9 : 15));
    } else if (finding.condition === 'caries') {
      parts.push(surfaceSpot(finding.surface, '#2c2c2c', 13));
    }
  }
  // Caries ocultas: zonas radiolúcidas que no están en el odontograma.
  for (const caries of hidden.filter((item) => item.tooth === p.tooth)) {
    // Dificultad variable: unas grandes y oscuras, otras pequeñas y tenues.
    const shade = Math.round(difficulty === 'hard' ? 95 + random() * 70 : 40 + random() * 70);
    const size = difficulty === 'hard' ? 4 + random() * 6 : 6 + random() * 9;
    parts.push(surfaceSpot(caries.surface, `rgb(${shade},${shade},${shade})`, size));
  }
  // Burnout cervical: una franja oscura en el cuello, a un lado. No es caries.
  if (difficulty === 'hard' && random() < 0.25) {
    const left = random() < 0.5;
    const x = left ? p.x + 6 : p.x + p.width - 6;
    const y = p.upper ? cervical + 8 : cervical - 8;
    parts.push(`<ellipse cx="${x}" cy="${y}" rx="5" ry="9" fill="rgb(120,120,120)"/>`);
  }
  if (has('crown')) {
    parts.push(
      `<rect x="${p.x + 2}" y="${crownTop - 2}" width="${p.width - 4}" height="${crownHeight + 4}" rx="${p.width * 0.22}" fill="#f6f6f6"/>`,
    );
  }
  return parts.join('');
}

// Elige al azar entre 1 y `max` caries ocultas en piezas presentes, sin
// corona ni implante, y en superficies sin otra condición registrada.
// Recuadro de la corona de una pieza, en fracciones del ancho y alto de la
// imagen: lo usa la portada para marcar dónde encontró algo la IA.
export function crownBox(tooth: number): { left: number; top: number; width: number; height: number } {
  const placed = place().find((p) => p.tooth === tooth);
  if (!placed) throw new Error(`Pieza fuera del catálogo: ${tooth}`);
  const height = 120;
  const top = placed.upper ? placed.bite - height : placed.bite;
  return {
    left: (placed.x - 8) / WIDTH,
    top: (top - 8) / HEIGHT,
    width: (placed.width + 16) / WIDTH,
    height: (height + 16) / HEIGHT,
  };
}

export function pickHidden(findings: readonly Finding[], random: () => number, max = 3): HiddenCaries[] {
  const blocked = new Set(
    findings
      .filter(
        (finding) =>
          finding.scope === 'tooth' && ['missing', 'crown', 'implant', 'extraction'].includes(finding.condition),
      )
      .map((finding) => finding.tooth),
  );
  const candidates = [...UPPER, ...LOWER].filter((tooth) => !blocked.has(tooth));
  const count = 1 + Math.floor(random() * max);
  const hidden: HiddenCaries[] = [];
  while (hidden.length < count && candidates.length > 0) {
    const tooth = candidates.splice(Math.floor(random() * candidates.length), 1)[0]!;
    const surfaces = (['occlusal', 'mesial', 'distal'] as const).filter(
      (surface) =>
        !findings.some(
          (finding) => finding.tooth === tooth && finding.scope === 'surface' && finding.surface === surface,
        ),
    );
    if (surfaces.length === 0) continue;
    hidden.push({ tooth, surface: surfaces[Math.floor(random() * surfaces.length)]! });
  }
  return hidden.sort((a, b) => a.tooth - b.tooth);
}

export function renderPanoramic(
  findings: readonly Finding[],
  hidden: readonly HiddenCaries[],
  seed: number,
  difficulty: Difficulty = 'easy',
): Buffer {
  const random = seededRandom(seed * 7919 + 1);
  const placed = place();
  const teeth = placed.map((p) => toothSvg(p, findings, hidden, random, difficulty)).join('');
  const labels = placed.map((p) => number(p.tooth, p.x + p.width / 2, p.upper ? 92 : HEIGHT - 104)).join('');
  // Grano: puntos tenues al azar, como el ruido de una placa.
  const grain = Array.from({ length: 900 }, () => {
    const shade = Math.floor(90 + random() * 120);
    return `<circle cx="${(random() * WIDTH).toFixed(1)}" cy="${(random() * HEIGHT).toFixed(1)}" r="${(0.6 + random() * 1.6).toFixed(1)}" fill="rgb(${shade},${shade},${shade})" opacity="0.18"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <radialGradient id="bone" cx="50%" cy="50%" r="60%">
      <stop offset="0%" stop-color="#5a5a5a"/>
      <stop offset="70%" stop-color="#2e2e2e"/>
      <stop offset="100%" stop-color="#121212"/>
    </radialGradient>
    <filter id="soft"><feGaussianBlur stdDeviation="${difficulty === 'hard' ? 2.6 : 1.6}"/></filter>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="#0d0d0d"/>
  <ellipse cx="${WIDTH / 2}" cy="${HEIGHT / 2}" rx="${WIDTH * 0.48}" ry="${HEIGHT * 0.42}" fill="url(#bone)"/>
  <g filter="url(#soft)">${teeth}</g>
  ${grain}
  ${labels}
</svg>`;
  return Buffer.from(new Resvg(svg, { background: '#0d0d0d' }).render().asPng());
}

// Lo que una radiografía muestra: lo que existe hoy en la boca. Lo planeado
// todavía no está (una corona planeada no se ve); una caries diagnosticada sí.
export function visibleFindings(findings: readonly Finding[]): Finding[] {
  return findings.filter(
    (finding) =>
      finding.status === 'done' ||
      finding.status === 'existing' ||
      (finding.status === 'diagnosis' && finding.condition !== 'extraction'),
  );
}

export function syntheticRadiograph(
  findings: readonly Finding[],
  seed: number,
  difficulty: Difficulty = 'easy',
  maxHidden = 3,
): SyntheticRadiograph {
  const visible = visibleFindings(findings);
  const hidden = pickHidden(visible, seededRandom(seed), maxHidden);
  return { png: renderPanoramic(visible, hidden, seed, difficulty), hidden };
}
