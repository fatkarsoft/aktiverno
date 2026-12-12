import { expect, it } from 'vitest';
import {
  hoursValid,
  presetRange,
  turkishFromIso,
  turkishFromWall,
  wallFromTurkish,
} from '../../mobile/src/lib/manage-format';

it('checks opening hours like the server: HH:mm, open before close, no overlaps per day', () => {
  expect(hoursValid([{ weekday: 1, open: '09:00', close: '18:00' }])).toBe(true);
  expect(
    hoursValid([
      { weekday: 1, open: '09:00', close: '12:00' },
      { weekday: 1, open: '13:00', close: '18:00' },
      { weekday: 2, open: '10:00', close: '11:00' },
    ]),
  ).toBe(true);
  expect(hoursValid([{ weekday: 1, open: '18:00', close: '09:00' }])).toBe(false);
  expect(hoursValid([{ weekday: 1, open: '9:00', close: '18:00' }])).toBe(false);
  expect(
    hoursValid([
      { weekday: 3, open: '09:00', close: '13:00' },
      { weekday: 3, open: '12:00', close: '18:00' },
    ]),
  ).toBe(false);
});
it('reads and writes Turkish date-times as Istanbul wall times', () => {
  expect(wallFromTurkish('13.12.2026 09:30')).toBe('2026-12-13T09:30');
  expect(wallFromTurkish('3.1.2027 7:05')).toBe('2027-01-03T07:05');
  expect(wallFromTurkish('31.02.2026 10:00')).toBeNull();
  expect(wallFromTurkish('13.12.2026 24:00')).toBeNull();
  expect(wallFromTurkish('2026-12-13T09:30')).toBeNull();
  expect(turkishFromWall('2026-12-13T09:30')).toBe('13.12.2026 09:30');
});
it('turns report presets into Istanbul day ranges', () => {
  expect(presetRange('last7', '2026-12-13')).toEqual({ from: '2026-12-07', to: '2026-12-13' });
  expect(presetRange('thisMonth', '2026-12-13')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  expect(presetRange('lastMonth', '2026-03-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  expect(presetRange('next30', '2026-12-13')).toEqual({ from: '2026-12-13', to: '2027-01-11' });
});
it('shows API instants in Istanbul time', () => {
  expect(turkishFromIso('2026-12-13T06:00:00.000Z')).toBe('13.12.2026 09:00');
  expect(turkishFromIso('2026-12-13T22:30:00.000Z')).toBe('14.12.2026 01:30');
});
