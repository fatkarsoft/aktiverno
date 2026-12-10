export type Slot = { start: string; end: string; remaining: number; bookable: boolean };
export type GuestFields = {
  units: string;
  people: string;
  name: string;
  phone: string;
  pickup: string;
  notes: string;
  reference: string;
  total: string;
};

export function shiftDay(day: string, delta: number) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function priceMinor(value: string) {
  const raw = value.trim();
  const grouped = /^[1-9]\d{0,2}(\.\d{3})+,\d{1,2}$/.test(raw);
  const normalized = (grouped ? raw.replaceAll('.', '') : raw).replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return NaN;
  return Math.round(Number(normalized) * 100);
}

export function bookingPayload(activityId: string, slot: Slot, fields: GuestFields, agency: boolean) {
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
  const name = fields.name.trim(),
    phone = fields.phone.trim();
  if (
    name.length < 2 ||
    name.length > 120 ||
    phone.replace(/\D/g, '').length < 5 ||
    phone.length > 40 ||
    !/^\+?[0-9 ()-]+$/.test(phone)
  )
    return { ok: false as const, error: 'guestError' as const };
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
      pickupInfo: fields.pickup.trim() || null,
      notes: fields.notes.trim() || null,
      ...(agency ? { agencyReference: fields.reference.trim() || null } : { totalMinor }),
    },
  };
}
