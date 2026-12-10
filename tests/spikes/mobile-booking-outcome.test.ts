import { expect, it } from 'vitest';
import { canRecordOutcome } from '../../mobile/src/lib/booking-outcome';

it('allows a permitted provider to record the outcome from the Istanbul start minute', () => {
  const booking = { status: 'CONFIRMED' as const, start: '2026-12-10T12:00' };
  const start = Date.parse('2026-12-10T09:00:00Z');
  const permissions = ['booking:complete'];
  expect(canRecordOutcome('PROVIDER', permissions, booking, start)).toBe(true);
  expect(canRecordOutcome('PROVIDER', permissions, booking, start - 1)).toBe(false);
  expect(canRecordOutcome('AGENCY', permissions, booking, start)).toBe(false);
  expect(canRecordOutcome('PROVIDER', [], booking, start)).toBe(false);
  for (const status of ['PENDING', 'COMPLETED', 'NO_SHOW', 'CANCELLED'] as const)
    expect(canRecordOutcome('PROVIDER', permissions, { ...booking, status }, start)).toBe(false);
});
