import { formatPhone } from './phone';

export type Slot = { start: string; end: string; remaining: number; bookable: boolean };
export type GuestFields = {
  units: string;
  people: string;
  name: string;
  phone: string;
  notes: string;
  hasTransfer: boolean;
  pickupPlace: string;
  total: string;
};

/**
 * People on ATV activities: two riders per vehicle, at most one vehicle with a single rider (the server's `ridersRange`,
 * src/modules/reservations/domain/booking.ts; tests/spikes keep them equal).
 */
export function ridersRange(activityType: string, units: number): { min: number; max: number } | null {
  if (units <= 0 || activityType.trim().toLocaleUpperCase('tr-TR') !== 'ATV') return null;
  return { min: units * 2 - 1, max: units * 2 };
}

export function shiftDay(day: string, delta: number) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/** Kuruş → what `priceMinor` reads back ("1500", "1500,50"), for prefilled price inputs. */
export function minorInput(minor: number) {
  const cents = minor % 100;
  return String(Math.floor(minor / 100)) + (cents ? ',' + String(cents).padStart(2, '0') : '');
}

export function priceMinor(value: string) {
  const raw = value.trim();
  const grouped = /^[1-9]\d{0,2}(\.\d{3})+,\d{1,2}$/.test(raw);
  const normalized = (grouped ? raw.replaceAll('.', '') : raw).replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return NaN;
  return Math.round(Number(normalized) * 100);
}

export function bookingPayload(
  activityId: string,
  slot: Slot,
  fields: GuestFields,
  agency: boolean,
  activityType = '',
) {
  const units = Number(fields.units),
    people = Number(fields.people);
  if (
    !/^\d+$/.test(fields.units) ||
    !/^\d+$/.test(fields.people) ||
    units < 1 ||
    units > 1000 ||
    people < 1 ||
    people > 10000
  )
    return { ok: false as const, error: 'counts' as const };
  const riders = ridersRange(activityType, units);
  if (riders && (people < riders.min || people > riders.max))
    return { ok: false as const, error: 'riders' as const, riders };
  const name = fields.name.trim();
  const phone = formatPhone(fields.phone);
  if (name.length < 2 || name.length > 120 || !phone) return { ok: false as const, error: 'guestError' as const };
  const pickupPlace = fields.pickupPlace.trim();
  if (fields.hasTransfer && pickupPlace.length < 2) return { ok: false as const, error: 'pickupPlaceError' as const };
  const totalMinor = priceMinor(fields.total);
  if (!agency && (!Number.isSafeInteger(totalMinor) || totalMinor > 1_000_000_000))
    return { ok: false as const, error: 'amount' as const };
  return {
    ok: true as const,
    body: {
      activityId,
      start: slot.start,
      end: slot.end,
      units,
      participants: people,
      leadGuestName: name,
      leadGuestPhone: phone,
      notes: fields.notes.trim() || null,
      hasTransfer: fields.hasTransfer,
      pickupPlace: fields.hasTransfer ? pickupPlace : null,
      ...(agency ? {} : { totalMinor }),
    },
  };
}
