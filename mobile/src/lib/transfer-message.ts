/**
 * WhatsApp message with a transfer booking's customer details (owner request 2026-12-20). It opens through a wa.me link
 * without a number, so the sender picks the driver or transfer company in WhatsApp and sends from their own number.
 * Copied to mobile/src/lib/transfer-message.ts (tests/spikes/transfer-message.test.ts keeps them identical).
 */
export type TransferMessageBooking = {
  number: number;
  activityName: string;
  /** Organization-local "YYYY-MM-DDTHH:mm". */
  start: string;
  end: string;
  leadGuestName: string;
  leadGuestPhone: string;
  pickupPlace: string | null;
  units: number;
  participants: number;
  notes: string | null;
};

export type TransferMessageLabels = {
  title: string;
  number: string;
  activity: string;
  when: string;
  customer: string;
  phone: string;
  pickup: string;
  vehicles: string;
  people: string;
  notes: string;
};

const day = (local: string) => `${local.slice(8, 10)}.${local.slice(5, 7)}.${local.slice(0, 4)}`;

export function transferMessage(b: TransferMessageBooking, l: TransferMessageLabels): string {
  const lines = [
    `*${l.title}*`,
    `${l.number}: ${b.number}`,
    `${l.activity}: ${b.activityName}`,
    `${l.when}: ${day(b.start)} ${b.start.slice(11, 16)}–${b.end.slice(11, 16)}`,
    `${l.customer}: ${b.leadGuestName}`,
    `${l.phone}: ${b.leadGuestPhone}`,
    `${l.pickup}: ${b.pickupPlace ?? '—'}`,
    [b.units > 0 ? `${l.vehicles}: ${b.units}` : null, b.participants > 0 ? `${l.people}: ${b.participants}` : null]
      .filter(Boolean)
      .join(' · '),
    b.notes?.trim() ? `${l.notes}: ${b.notes.trim()}` : null,
  ];
  return lines.filter((line): line is string => !!line).join('\n');
}

/** wa.me link with the text and no number: WhatsApp asks the sender whom to send it to. */
export function whatsAppShareLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
