import type { Finding } from '@dental/shared';

// Guion de la portada: una consulta ficticia, hallazgo por hallazgo, como la
// dictaría la dentista. Los tratamientos con precio arman el presupuesto.
export type Treatment = 'resin' | 'root_canal' | 'crown' | 'implant';

export interface ScriptStep {
  finding: Finding;
  plan?: { treatment: Treatment; priceUsd: number };
}

export const SCRIPT: readonly ScriptStep[] = [
  {
    finding: { scope: 'surface', tooth: 16, surface: 'occlusal', condition: 'caries', status: 'diagnosis' },
    plan: { treatment: 'resin', priceUsd: 45 },
  },
  {
    finding: { scope: 'surface', tooth: 24, surface: 'mesial', condition: 'caries', status: 'diagnosis' },
    plan: { treatment: 'resin', priceUsd: 45 },
  },
  { finding: { scope: 'surface', tooth: 21, surface: 'mesial', condition: 'resin', status: 'existing' } },
  {
    finding: { scope: 'tooth', tooth: 36, condition: 'root_canal', status: 'diagnosis' },
    plan: { treatment: 'root_canal', priceUsd: 180 },
  },
  {
    finding: { scope: 'tooth', tooth: 36, condition: 'crown', status: 'planned' },
    plan: { treatment: 'crown', priceUsd: 320 },
  },
  { finding: { scope: 'tooth', tooth: 46, condition: 'missing', status: 'existing' } },
  {
    finding: { scope: 'tooth', tooth: 46, condition: 'implant', status: 'planned' },
    plan: { treatment: 'implant', priceUsd: 950 },
  },
];

// Segundo acto: la caries que la IA encuentra en la radiografía de la portada
// (public/landing/panoramic.webp, hecha con apps/api/scripts/landing-panoramic.ts)
// y el recuadro de la 26 en esa imagen, en fracciones de su ancho y alto.
export const RADIOGRAPH = {
  finding: {
    scope: 'surface',
    tooth: 26,
    surface: 'distal',
    condition: 'caries',
    status: 'diagnosis',
  } satisfies Finding,
  plan: { treatment: 'resin' as Treatment, priceUsd: 45 },
  box: { left: 0.7175, top: 0.3132, width: 0.0675, height: 0.1659 },
} as const;
