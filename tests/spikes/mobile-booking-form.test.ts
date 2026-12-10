import { expect, it } from 'vitest';
import { bookingPayload, shiftDay } from '../../mobile/src/lib/booking-form';
const slot = { start: '2026-12-11T05:00', end: '2026-12-11T06:00', remaining: 3, bookable: true };
const fields = {
  units: '2',
  people: '5',
  name: ' Test Guest ',
  phone: '05000000000',
  notes: '',
  pickup: '',
  reference: 'AG-1',
  total: '1.250,50',
};
it('prices a provider booking in minor units and preserves the interval displayed', () => {
  expect(bookingPayload('id', slot, fields, false)).toMatchObject({
    ok: true,
    body: { totalMinor: 125050, units: 2, participants: 5, start: slot.start, end: slot.end },
  });
});
it('omits prices for agency requests', () => {
  const result = bookingPayload('id', slot, fields, true);
  expect(result).toMatchObject({ ok: true, body: { agencyReference: 'AG-1' } });
  if (result.ok) expect(result.body).not.toHaveProperty('totalMinor');
});
it('rejects invalid capacity, guest, people and price inputs', () => {
  for (const patch of [
    { units: '1001' },
    { units: '1.2' },
    { people: '0' },
    { phone: 'wrong' },
    { phone: '-----' },
    { phone: '12+345' },
    { total: '' },
    { total: '-1' },
    { total: '0.500' },
    { total: '1.250' },
    { total: '01.250' },
    { total: '10000001' },
  ])
    expect(bookingPayload('id', slot, { ...fields, ...patch }, false).ok).toBe(false);
});
it('steps across month and year boundaries', () => {
  expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
});

it('lets the server evaluate capacity that changed after selection', () => {
  expect(bookingPayload('id', { ...slot, remaining: 1 }, fields, false)).toMatchObject({
    ok: true,
    body: { units: 2 },
  });
});

it('accepts decimal entry and a formatted international guest number', () => {
  expect(bookingPayload('id', slot, { ...fields, total: '1.25', phone: '+90 (555) 000-0000' }, false)).toMatchObject({
    ok: true,
    body: { totalMinor: 125 },
  });
});
