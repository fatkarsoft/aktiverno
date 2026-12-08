import { describe, expect, it } from 'vitest';
import { isTimeZone, slugify } from './organization';

describe('slugify', () => {
  it('transliterates Turkish letters and joins words', () => {
    expect(slugify('Kapadokya Balon Turları & Şirketi')).toBe('kapadokya-balon-turlari-sirketi');
    expect(slugify('  İstanbul   ÇÖĞÜ ')).toBe('istanbul-cogu');
  });

  it('falls back for names without letters or digits and caps the length', () => {
    expect(slugify('!!!')).toBe('organization');
    expect(slugify('a'.repeat(80))).toHaveLength(48);
  });
});

describe('isTimeZone', () => {
  it('accepts IANA zones and rejects other values', () => {
    expect(isTimeZone('Europe/Istanbul')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('Mars/Base')).toBe(false);
    expect(isTimeZone('GMT+3')).toBe(false);
  });
});
