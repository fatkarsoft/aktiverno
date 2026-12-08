import { describe, expect, it } from 'vitest';
import { slugify } from './organization';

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
