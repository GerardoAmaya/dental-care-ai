import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Comprueba el contraste WCAG de los pares de tokens en ambos temas, leyendo
// tokens.css directamente: si alguien cambia un color, el CI lo detecta.

const css = readFileSync(path.join(import.meta.dirname, 'tokens.css'), 'utf8');

function themeBlock(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  const block = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  const tokens: Record<string, string> = {};
  for (const match of block.matchAll(/--(color-[\w-]+):\s*(#[0-9a-f]{6})/gi)) tokens[match[1]!] = match[2]!;
  return tokens;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// [primer plano, fondo, mínimo]. 4.5 para texto, 3 para bordes de foco y
// elementos gráficos del odontograma (WCAG 1.4.11).
const PAIRS: [string, string, number][] = [
  ['color-text', 'color-background', 4.5],
  ['color-text', 'color-surface', 4.5],
  ['color-text-muted', 'color-background', 4.5],
  ['color-text-muted', 'color-surface', 4.5],
  ['color-on-brand', 'color-brand', 4.5],
  ['color-brand', 'color-background', 4.5],
  ['color-danger', 'color-background', 4.5],
  ['color-focus', 'color-background', 3],
  ['color-border-strong', 'color-background', 3],
  ['color-border-strong', 'color-surface', 3],
  ['color-odontogram-pending', 'color-background', 4.5],
  ['color-odontogram-done', 'color-background', 4.5],
  ['color-on-film', 'color-film', 4.5],
  ['color-on-film-muted', 'color-film', 4.5],
  ['color-film-accent', 'color-film', 4.5],
  ['color-on-film', 'color-film-raised', 4.5],
  ['color-on-film-muted', 'color-film-raised', 4.5],
];

describe.each([
  ['claro', ":root,\n[data-theme='light']"],
  ['oscuro', "[data-theme='dark']"],
])('tema %s', (_name, selector) => {
  const tokens = themeBlock(selector);

  it.each(PAIRS)('%s sobre %s cumple %s:1', (fg, bg, min) => {
    expect(tokens[fg], `falta --${fg}`).toBeDefined();
    expect(tokens[bg], `falta --${bg}`).toBeDefined();
    expect(contrast(tokens[fg]!, tokens[bg]!)).toBeGreaterThanOrEqual(min);
  });
});
