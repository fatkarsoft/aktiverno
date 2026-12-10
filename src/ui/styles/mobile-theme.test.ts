import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The mobile app (ADR-0017) must look like the web: every HeroUI Native theme color in `mobile/src/global.css` has to
 * resolve to the same value as the web's Untitled UI token it maps to (docs/UI_GUIDELINES.md §5). Change a web token and
 * this test fails until the mobile theme follows.
 */
export const MOBILE_THEME_MAP: Record<string, string> = {
  '--background': '--color-bg-primary',
  '--foreground': '--color-text-primary',
  '--surface': '--color-bg-primary_alt',
  '--surface-secondary': '--color-bg-secondary',
  '--surface-tertiary': '--color-bg-tertiary',
  '--overlay': '--color-bg-primary_alt',
  '--muted': '--color-text-tertiary',
  '--default': '--color-bg-tertiary',
  '--accent': '--color-bg-brand-solid',
  '--accent-foreground': '--color-white',
  '--focus': '--color-focus-ring',
  '--link': '--color-text-brand-secondary',
  '--border': '--color-border-secondary',
  '--separator': '--color-border-secondary',
  '--field-background': '--color-bg-primary',
  '--field-foreground': '--color-text-primary',
  '--field-placeholder': '--color-text-placeholder',
  '--field-border': '--color-border-primary',
  '--danger': '--color-bg-error-solid',
  '--warning': '--color-fg-warning-primary',
  '--success': '--color-fg-success-primary',
};

type Mode = 'light' | 'dark';
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

/** `{ ... }` body of the first block opening with `opener` (balanced braces). */
function block(css: string, opener: string): string {
  const start = css.indexOf(opener);
  if (start < 0) throw new Error(`block not found: ${opener}`);
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) return css.slice(css.indexOf('{', start) + 1, i);
  }
  throw new Error(`unbalanced block: ${opener}`);
}

/** Custom properties declared in a CSS text; the first declaration wins. */
function declarations(css: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [, name = '', value = ''] of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    if (!found.has(name)) found.set(name, value.replace(/\s+/g, ' ').trim());
  }
  return found;
}

const webTheme = read('./theme.css');
const darkBlock = block(webTheme, '.dark-mode');
const webLight = declarations(webTheme.replace(darkBlock, ''));
const webDark = declarations(darkBlock);
const palette = declarations(read('../../../node_modules/tailwindcss/theme.css'));

/** A web token's final value in a mode: dark overrides first, then light, then Tailwind's palette; `var()` followed. */
export function webValue(token: string, mode: Mode): string {
  const raw = (mode === 'dark' ? webDark.get(token) : undefined) ?? webLight.get(token) ?? palette.get(token);
  if (raw === undefined) throw new Error(`unknown web token ${token}`);
  const reference = /^var\((--[\w-]+)\)$/.exec(raw);
  return reference?.[1] ? webValue(reference[1], mode) : raw;
}

/** Same color, same text: `rgb(r g b)` as hex, oklch's `none` hue as 0 (the mobile CSS engine reads only these forms). */
export function normalize(value: string): string {
  const rgb = /^rgb\((\d+) (\d+) (\d+)\)$/.exec(value);
  if (rgb)
    return `#${rgb
      .slice(1)
      .map((n) => Number(n).toString(16).padStart(2, '0'))
      .join('')}`;
  return value.replace(/ none\)$/, ' 0)').toLowerCase();
}

const mobileCss = read('../../../mobile/src/global.css');
const mobile: Record<Mode, Map<string, string>> = {
  light: declarations(block(mobileCss, '@variant light')),
  dark: declarations(block(mobileCss, '@variant dark')),
};

describe('mobile theme follows the web tokens (ADR-0017)', () => {
  for (const mode of ['light', 'dark'] as const) {
    it(`${mode}: every mapped HeroUI Native color equals its web token`, () => {
      const mismatches = Object.entries(MOBILE_THEME_MAP)
        .map(([variable, token]) => ({
          variable,
          token,
          web: normalize(webValue(token, mode)),
          mobile: mobile[mode].get(variable),
        }))
        .filter(({ web, mobile: value }) => value !== web);
      expect(mismatches).toEqual([]);
    });
  }
});
