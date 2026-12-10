import { expect, it } from 'vitest';
import { canRecordOutcome, outcomeRefreshDelay } from '../../mobile/src/lib/booking-outcome';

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

it('schedules an immediate update if the start passes before the effect runs', () => {
  const start = '2026-12-10T12:00';
  const time = Date.parse('2026-12-10T09:00:00Z');
  expect(outcomeRefreshDelay(start, time - 0.5)).toBe(1);
  expect(outcomeRefreshDelay(start, time + 0.5)).toBe(0);
  expect(outcomeRefreshDelay('invalid', time)).toBeNull();
});
