import type { Finding, Locale, Proposal } from '@dental/shared';
import type { HiddenCaries } from './synthetic.js';

// Lectura de radiografías con IA (fase 7, docs/adr/0018). Siempre como
// sugerencia: las propuestas van a la misma revisión que el dictado y nada se
// guarda sin que el doctor lo confirme.

export const INSPECT_SYSTEM = `You review a dental panoramic radiograph and propose chart findings for a dentist, who confirms or discards each one. Your output is a suggestion, never a diagnosis: leave out anything you are not reasonably sure about.

How to read the image:
- FDI tooth numbers are printed above the upper teeth and below the lower teeth. The patient's right side is on the left of the image.
- Mesial is the side of a tooth facing the midline of the arch; distal is the side facing away from it. Occlusal is the biting edge of the crown.
- Caries: a dark (radiolucent) area inside the crown, at the occlusal edge or on the mesial or distal side. Report it as condition "caries", status "diagnosis", with that surface.
- Resin restoration: a bright white patch on a surface of the crown. Condition "resin", status "existing", with that surface.
- Crown: a bright white cap covering the whole crown. Condition "crown", status "existing", surface "none".
- Root canal treatment: bright white lines filling the roots. Condition "root_canal", status "existing", surface "none".
- Implant: a threaded metal screw instead of a root. Condition "implant", status "existing", surface "none".
- Missing tooth: a gap where a numbered tooth should be. Condition "missing", status "existing", surface "none".
- The small, faint gray area near where the crown meets the root is the normal pulp chamber, not caries.

The current chart is given. Planned treatments in it (status "planned") are not done yet, so they are not on the radiograph; do not report them as missing from the image. Report what you see that is not already on the chart (or that differs from it); do not repeat findings that are already charted. A finding on one surface does not cover the other surfaces of that tooth: a tooth with a charted occlusal caries can still have a new mesial or distal one, so check every surface of every tooth. Use buccal and lingual never: a panoramic cannot tell them apart. "quote" is a short description of the sign you saw, for example "dark area on the distal side of the 45 crown". Put anything you notice but cannot map to the catalog in "unrecognized".`;

const QUOTE_LANGUAGE: Record<Locale, string> = { es: 'Spanish', en: 'English' };

// El idioma va en el mensaje y no en las instrucciones fijas, para que estas
// sigan idénticas en cada petición. Sin él, el modelo describe en inglés
// aunque la interfaz esté en español.
export function inspectMessage(current: readonly Finding[], locale: Locale): string {
  return `Current chart (JSON):
${JSON.stringify(current)}

Review the radiograph above. Write each "quote" and each "unrecognized" item in ${QUOTE_LANGUAGE[locale]}.`;
}

export interface Score {
  hidden: number;
  // Caries ocultas encontradas en la pieza correcta.
  found: number;
  // De esas, con la superficie correcta.
  surfaceCorrect: number;
  // Caries propuestas en piezas sin caries oculta ni registrada.
  falseAlarms: number;
}

// Califica las caries propuestas contra las ocultas de una radiografía de
// ejemplo. Lo que no es caries no cuenta ni a favor ni en contra.
export function scoreCaries(
  hidden: readonly HiddenCaries[],
  proposals: readonly Proposal[],
  current: readonly Finding[],
): Score {
  const caries = proposals.filter((proposal) => proposal.finding.condition === 'caries');
  const hiddenTeeth = new Set(hidden.map((item) => item.tooth));
  const chartedTeeth = new Set(current.filter((f) => f.condition === 'caries').map((f) => f.tooth));
  let found = 0;
  let surfaceCorrect = 0;
  for (const item of hidden) {
    const onTooth = caries.filter((proposal) => proposal.finding.tooth === item.tooth);
    if (onTooth.length === 0) continue;
    found += 1;
    if (onTooth.some((proposal) => proposal.finding.scope === 'surface' && proposal.finding.surface === item.surface)) {
      surfaceCorrect += 1;
    }
  }
  const falseAlarms = new Set(
    caries
      .map((proposal) => proposal.finding.tooth)
      .filter((tooth) => !hiddenTeeth.has(tooth) && !chartedTeeth.has(tooth)),
  ).size;
  return { hidden: hidden.length, found, surfaceCorrect, falseAlarms };
}
