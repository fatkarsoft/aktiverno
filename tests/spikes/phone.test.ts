import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatPhone as mobileFormat } from '../../mobile/src/lib/phone';
import { formatPhone } from '../../src/shared/phone';

const cases: [string, string | null][] = [
  ['0555 111 22 33', '+90 555 111 22 33'],
  ['5551112233', '+90 555 111 22 33'],
  ['+90 (555) 111-22-33', '+90 555 111 22 33'],
  ['0090 555 111 22 33', '+90 555 111 22 33'],
  ['0242 123 45 67', '+90 242 123 45 67'],
  ['0850 222 33 44', '+90 850 222 33 44'],
  ['+49 30 1234567', '+49301234567'],
  ['0044 20 7946 0958', '+442079460958'],
  ['+1 212 555 0100', '+12125550100'],
  ['0555 111 22', null],
  ['0155 111 22 33', null],
  ['+90 555 111 22 333', null],
  ['12+345', null],
  ['-----', null],
  ['+0 123 456 789', null],
  ['abc', null],
  ['+1234567', null],
  ['', null],
];

describe('customer phone numbers', () => {
  it.each(cases)('%s → %s', (input, expected) => {
    expect(formatPhone(input)).toBe(expected);
    expect(mobileFormat(input)).toBe(expected);
  });

  it('keeps the app copy identical to the server rule', () => {
    const body = (path: string) =>
      readFileSync(path, 'utf8').slice(readFileSync(path, 'utf8').indexOf('export function'));
    expect(body('mobile/src/lib/phone.ts')).toBe(body('src/shared/phone.ts'));
  });
});
