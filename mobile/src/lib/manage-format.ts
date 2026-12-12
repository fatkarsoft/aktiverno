import { shiftDay } from './booking-form';

/** Pure helpers of the management screens (SPR-015-T011/T012), unit-tested in tests/spikes. */

export type OpeningRange = { weekday: number; open: string; close: string };

/** `1250` / `1250,5` from kuruş. */
export const formatTry = (minor: number) =>
  new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(minor / 100);

/** HH:mm within a day. */
export const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/** Ranges are valid HH:mm, open before close and do not overlap on a day (the server checks the same). */
export function hoursValid(ranges: readonly OpeningRange[]) {
  for (let day = 1; day <= 7; day++) {
    const sorted = ranges.filter((r) => r.weekday === day).sort((a, b) => a.open.localeCompare(b.open));
    for (let i = 0; i < sorted.length; i++) {
      const r = sorted[i]!;
      if (!isTime(r.open) || !isTime(r.close) || r.open >= r.close) return false;
      if (i > 0 && sorted[i - 1]!.close > r.open) return false;
    }
  }
  return true;
}

/** `13.12.2026 09:30` → `2026-12-13T09:30` (Europe/Istanbul wall time), or null. */
export function wallFromTurkish(text: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const [, d, mo, y, h, mi] = m;
  const wall = `${y}-${mo!.padStart(2, '0')}-${d!.padStart(2, '0')}T${h!.padStart(2, '0')}:${mi}`;
  const date = new Date(wall.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== wall.slice(0, 10)) return null;
  return isTime(wall.slice(11)) ? wall : null;
}

/** `2026-12-13T09:30` → `13.12.2026 09:30`. */
export const turkishFromWall = (wall: string) =>
  `${wall.slice(8, 10)}.${wall.slice(5, 7)}.${wall.slice(0, 4)} ${wall.slice(11, 16)}`;

/** Period of a preset, Istanbul days. */
export function presetRange(
  preset: 'last7' | 'thisMonth' | 'lastMonth' | 'next30',
  today: string,
): { from: string; to: string } {
  const monthStart = today.slice(0, 8) + '01';
  switch (preset) {
    case 'last7':
      return { from: shiftDay(today, -6), to: today };
    case 'thisMonth': {
      const next = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1));
      return { from: monthStart, to: shiftDay(next.toISOString().slice(0, 10), -1) };
    }
    case 'lastMonth': {
      const last = shiftDay(monthStart, -1);
      return { from: last.slice(0, 8) + '01', to: last };
    }
    case 'next30':
      return { from: today, to: shiftDay(today, 29) };
  }
}

/** A UTC instant from the API (`2026-12-13T06:00:00.000Z`) as `13.12.2026 09:00` in Europe/Istanbul. */
export function turkishFromIso(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.day}.${parts.month}.${parts.year} ${parts.hour}:${parts.minute}`;
}
