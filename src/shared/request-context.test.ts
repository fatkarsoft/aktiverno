import { describe, expect, it } from 'vitest';
import { resolveLocale } from './request-context';
import { requestIdFrom } from './request-id';

describe('resolveLocale', () => {
  it.each([
    [null, 'tr'],
    ['en-US,en;q=0.9', 'en'],
    ['de-DE,en;q=0.5,tr;q=0.8', 'tr'],
    ['fr', 'tr'],
    ['en;q=0', 'tr'],
    ['TR', 'tr'],
  ])('%s → %s', (header, expected) => {
    expect(resolveLocale(header)).toBe(expected);
  });
});

describe('requestIdFrom', () => {
  it('reuses a safe incoming id', () => {
    expect(requestIdFrom(new Headers({ 'x-request-id': 'abc-12345678' }))).toBe('abc-12345678');
  });

  it('replaces unsafe or missing ids', () => {
    expect(requestIdFrom(new Headers({ 'x-request-id': 'bad id <script>' }))).toMatch(/^[0-9a-f-]{36}$/);
    expect(requestIdFrom(new Headers())).toMatch(/^[0-9a-f-]{36}$/);
  });
});
