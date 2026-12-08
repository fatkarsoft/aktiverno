import { describe, expect, it } from 'vitest';
import { formatLira, parseLira } from '@/features/shared/money';

describe('lira amounts', () => {
  it('parses Turkish and plain notations into kuruş', () => {
    expect(parseLira('')).toBeNull();
    expect(parseLira('1250')).toBe(125_000);
    expect(parseLira('1.250,50')).toBe(125_050);
    expect(parseLira('1250,5')).toBe(125_050);
    expect(parseLira('1250.5')).toBe(125_050);
    expect(parseLira('1.250')).toBe(125_000); // what formatLira shows: saving unchanged values round-trips
    expect(parseLira('1.250.000')).toBe(125_000_000);
    expect(parseLira('12,345')).toBeNaN();
    expect(parseLira('-5')).toBeNaN();
    expect(parseLira('abc')).toBeNaN();
  });

  it('formats kuruş for the inputs', () => {
    expect(formatLira(125_000)).toBe('1.250');
    expect(formatLira(125_050)).toBe('1.250,50');
  });
});
