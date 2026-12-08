/**
 * Activity rules (FR-CAT-02/03, ADR-0011). Framework-independent: plain data in, readiness issues out.
 */
export type BookingMode = 'SESSION' | 'RENTAL';
export type BookingUnit = 'PARTICIPANT' | 'RESOURCE';
export type RequirementMode = 'PER_PARTICIPANT' | 'PER_BOOKING' | 'PER_GROUP' | 'PER_UNIT';
export type OpeningHours = { weekday: number; open: string; close: string }[];

export type ActivityFacts = {
  name: string;
  bookingMode: BookingMode;
  bookingUnit: BookingUnit;
  durationMinutes: number | null;
  rentalMinMinutes: number | null;
  rentalMaxMinutes: number | null;
  rentalStepMinutes: number | null;
  openingHours: OpeningHours | null;
  sessionCapacity: number | null;
  categoryWeights: number[];
  requirementModes: RequirementMode[];
};

export type ReadinessIssue =
  | 'NAME_MISSING'
  | 'DURATION_MISSING'
  | 'RENTAL_RULES_MISSING'
  | 'RENTAL_RANGE_INVALID'
  | 'OPENING_HOURS_MISSING'
  | 'CATEGORIES_MISSING'
  | 'CAPACITY_LIMIT_MISSING'
  | 'UNIT_POOL_MISSING'
  | 'REQUIREMENT_MODE_INVALID';

const minutesOf = (hhmm: string) => {
  const [h = '', m = ''] = hhmm.split(':');
  return Number(h) * 60 + Number(m);
};

/** Opening hours are well formed: weekday 1 (Mon)…7 (Sun), `HH:mm`, open before close, no overlaps on one day. */
export function openingHoursValid(hours: OpeningHours): boolean {
  const byDay = new Map<number, [number, number][]>();
  for (const slot of hours) {
    if (!Number.isInteger(slot.weekday) || slot.weekday < 1 || slot.weekday > 7) return false;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.open) || !/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(slot.close))
      return false;
    const range: [number, number] = [minutesOf(slot.open), minutesOf(slot.close)];
    if (range[0] >= range[1]) return false;
    const day = byDay.get(slot.weekday) ?? [];
    if (day.some(([s, e]) => range[0] < e && s < range[1])) return false;
    byDay.set(slot.weekday, [...day, range]);
  }
  return true;
}

/** Participant limits per booking: the minimum may not exceed the maximum (either may be unset). */
export function participantLimitsValid(min: number | null, max: number | null): boolean {
  return min === null || max === null || min <= max;
}

/** Requirement modes allowed for a booking unit (ADR-0011): RESOURCE → exactly one PER_UNIT (+ PER_BOOKING extras). */
export function requirementModesValid(unit: BookingUnit, modes: readonly RequirementMode[]): boolean {
  if (unit === 'RESOURCE') {
    return (
      modes.filter((m) => m === 'PER_UNIT').length <= 1 && modes.every((m) => m === 'PER_UNIT' || m === 'PER_BOOKING')
    );
  }
  return !modes.includes('PER_UNIT');
}

/** What is missing before an activity can be activated (sold). Empty = ready. */
export function readinessIssues(a: ActivityFacts): ReadinessIssue[] {
  const issues: ReadinessIssue[] = [];
  if (!a.name.trim()) issues.push('NAME_MISSING');
  if (a.bookingMode === 'SESSION' && !a.durationMinutes) issues.push('DURATION_MISSING');
  if (a.bookingMode === 'RENTAL') {
    if (!a.rentalMinMinutes || !a.rentalMaxMinutes || !a.rentalStepMinutes) issues.push('RENTAL_RULES_MISSING');
    else if (a.rentalMinMinutes > a.rentalMaxMinutes) issues.push('RENTAL_RANGE_INVALID');
    if (!a.openingHours || a.openingHours.length === 0) issues.push('OPENING_HOURS_MISSING');
  }
  if (!requirementModesValid(a.bookingUnit, a.requirementModes)) issues.push('REQUIREMENT_MODE_INVALID');
  if (a.bookingUnit === 'RESOURCE') {
    if (!a.requirementModes.includes('PER_UNIT')) issues.push('UNIT_POOL_MISSING');
  } else {
    if (!a.categoryWeights.some((w) => w > 0)) issues.push('CATEGORIES_MISSING');
    // Something must bound how many participants can be sold: a resource requirement or (sessions) a session cap.
    const limited =
      a.requirementModes.some((m) => m === 'PER_PARTICIPANT' || m === 'PER_GROUP') ||
      (a.bookingMode === 'SESSION' && a.sessionCapacity !== null && a.sessionCapacity > 0);
    if (!limited) issues.push('CAPACITY_LIMIT_MISSING');
  }
  return issues;
}
