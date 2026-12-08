import { describe, expect, it } from 'vitest';
import { localeFromHeaders, resolveLocale } from './request-context';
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

describe('localeFromHeaders', () => {
  it('prefers a valid language cookie over Accept-Language', () => {
    const headers = new Headers({ cookie: 'a=1; NEXT_LOCALE=en; b=2', 'accept-language': 'tr-TR' });
    expect(localeFromHeaders(headers)).toBe('en');
  });

  it('ignores an unsupported cookie value and falls back to Accept-Language, then Turkish', () => {
    expect(localeFromHeaders(new Headers({ cookie: 'NEXT_LOCALE=de', 'accept-language': 'en-US' }))).toBe('en');
    expect(localeFromHeaders(new Headers())).toBe('tr');
  });

  it.each(['%', '%FF', '%E0%A4%A'])('falls back without throwing on a malformed cookie (%s)', (value) => {
    expect(localeFromHeaders(new Headers({ cookie: `NEXT_LOCALE=${value}`, 'accept-language': 'en' }))).toBe('en');
    expect(localeFromHeaders(new Headers({ cookie: `NEXT_LOCALE=${value}` }))).toBe('tr');
  });
});
