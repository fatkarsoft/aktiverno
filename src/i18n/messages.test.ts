import { describe, expect, it } from 'vitest';
import en from './messages/en.json';
import tr from './messages/tr.json';

const keys = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`))
    : [prefix.slice(0, -1)];

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)/g)].map((match) => match[1]).sort();

describe('message catalogs', () => {
  it('have the same keys in Turkish and English', () => {
    expect(keys(en).sort()).toEqual(keys(tr).sort());
  });

  it('use the same ICU placeholders in both languages', () => {
    const lookup = (catalog: unknown, path: string) =>
      path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], catalog) as string;
    for (const path of keys(tr)) expect(placeholders(lookup(en, path)), path).toEqual(placeholders(lookup(tr, path)));
  });
});
