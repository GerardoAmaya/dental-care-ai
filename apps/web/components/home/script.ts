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
