/**
 * Wall-clock times in an organization's IANA time zone ↔ UTC instants (AGENTS.md §5: store UTC, convert with the
 * organization's zone). No dependency: uses Intl offsets. A wall time inside a DST gap resolves to the later offset;
 * an ambiguous (repeated) wall time resolves to the first occurrence.
 */
const WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

function offsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/**
 * Parse `YYYY-MM-DDTHH:mm` as a wall time in `timeZone`; null if malformed or not a real calendar date.
 * DST policy (explicit): a wall time that occurs twice (clocks go back) resolves to the **earlier** instant; a wall time
 * that does not exist (clocks go forward) is moved **forward** by the gap (02:30 in a 02:00→03:00 gap becomes 03:30).
 */
export function wallTimeToUtc(wall: string, timeZone: string): Date | null {
  const match = WALL.exec(wall);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number) as [number, number, number, number, number, number];
  const naive = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(naive);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59)
    return null;
  // Offsets in effect shortly before and after; a transition changes the offset at most once within a day.
  const before = offsetMs(naive - 24 * 3600_000, timeZone);
  const after = offsetMs(naive + 24 * 3600_000, timeZone);
  const candidates = [...new Set([before, after])]
    .map((offset) => naive - offset)
    .filter((instant) => utcToWallTime(new Date(instant), timeZone) === wall)
    .sort((a, b) => a - b);
  if (candidates[0] !== undefined) return new Date(candidates[0]);
  // Gap: interpret with the offset before the change, which lands after the gap.
  return new Date(naive - before);
}

/** Format a UTC instant as `YYYY-MM-DDTHH:mm` wall time in `timeZone` (for date-time inputs). */
export function utcToWallTime(instant: Date, timeZone: string): string {
  const shifted = new Date(instant.getTime() + offsetMs(instant.getTime(), timeZone));
  return shifted.toISOString().slice(0, 16);
}
