import { expect, it } from 'vitest';
import { bookingActions } from '../../mobile/src/lib/booking-actions';

const now = Date.parse('2026-12-13T10:00+03:00');
const base = {
  status: 'CONFIRMED' as const,
  start: '2026-12-13T12:00',
  end: '2026-12-13T14:00',
  pendingChange: null,
  agencyId: 'agency',
};
const change = {
  id: 'c',
  start: '2026-12-14T12:00',
  end: '2026-12-14T14:00',
  units: 2,
  participants: 4,
  holdExpiresAt: '2026-12-14T10:00',
  createdAt: '2026-12-13T09:00',
};
const all = ['booking:update', 'booking:cancel'];

it('lets staff edit before the start and cancel confirmed bookings until the end', () => {
  expect(bookingActions('PROVIDER', all, base, now)).toEqual({
    edit: true,
    cancel: true,
    withdraw: false,
    decide: false,
  });
  const started = Date.parse('2026-12-13T13:00+03:00');
  expect(bookingActions('PROVIDER', all, base, started)).toMatchObject({ edit: false, cancel: true });
  const ended = Date.parse('2026-12-13T14:00+03:00');
  expect(bookingActions('PROVIDER', all, base, ended).cancel).toBe(false);
  expect(bookingActions('PROVIDER', all, { ...base, status: 'COMPLETED' }, now)).toMatchObject({
    edit: false,
    cancel: false,
  });
});
it('sends provider decisions on pending requests to Approvals instead of cancel', () => {
  const pending = { ...base, status: 'PENDING' as const };
  expect(bookingActions('PROVIDER', all, pending, now)).toMatchObject({ cancel: false, decide: true });
  expect(bookingActions('PROVIDER', all, { ...pending, agencyId: null }, now).decide).toBe(false);
  expect(bookingActions('PROVIDER', all, { ...base, pendingChange: change }, now).decide).toBe(true);
});
it('lets agencies cancel their requests and withdraw change requests', () => {
  const pending = { ...base, status: 'PENDING' as const };
  expect(bookingActions('AGENCY', all, pending, now)).toEqual({
    edit: true,
    cancel: true,
    withdraw: false,
    decide: false,
  });
  expect(bookingActions('AGENCY', all, { ...base, pendingChange: change }, now).withdraw).toBe(true);
  expect(bookingActions('AGENCY', ['booking:read'], { ...base, pendingChange: change }, now)).toEqual({
    edit: false,
    cancel: false,
    withdraw: false,
    decide: false,
  });
});
