import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  resolve(__dirname, '../../../packages/ui/src/styles/globals.css'),
  'utf8',
);

/** The custom properties of the first top-level block opened by `selector`. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  expect(start).toBeGreaterThanOrEqual(0);
  const body = css.slice(
    css.indexOf('{', start) + 1,
    css.indexOf('\n}', start),
  );
  return Object.fromEntries(
    [...body.matchAll(/--color-([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map(
      ([, name, hex]) => [name, hex.toLowerCase()],
    ),
  );
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = ['text-primary', 'text-secondary', 'text-tertiary'];
const SURFACES = ['surface-base', 'surface-muted', 'surface-raised'];

describe('theme-contrast › text tokens meet AA', () => {
  it('measures known pairs correctly', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#8c827a', '#efebe3')).toBeCloseTo(3.16, 2);
  });

  it.each([
    ['light', '@theme {'],
    ['dark', '.dark,'],
  ])(
    '%s theme: every text token is at least 4.5:1 on every surface',
    (_, selector) => {
      const t = tokens(selector);
      for (const text of TEXT) {
        for (const surface of SURFACES) {
          expect(t[text], `${text} in ${selector}`).toBeDefined();
          expect(t[surface], `${surface} in ${selector}`).toBeDefined();
          expect(
            contrast(t[text], t[surface]),
            `${text} ${t[text]} on ${surface} ${t[surface]}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );
});
