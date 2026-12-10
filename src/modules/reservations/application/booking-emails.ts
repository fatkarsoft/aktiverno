import type { EmailMessage } from '@/infrastructure/email/mailer';

/**
 * Booking notification emails (S9, Turkish only per ADR-0012). Pure rendering, so wording is unit-tested. No guest data
 * (name, phone, pickup) — the recipient opens the booking in the app for details. Every value is HTML-escaped.
 */
export type BookingEmailData = {
  to: string;
  link: string;
  /** Booking number (ADR-0015). */
  number: number;
  activityName: string;
  providerName: string;
  agencyName: string;
  when: string;
  amount: string;
  /** Null while the provider has not priced an agency request yet (ADR-0014): the email then shows no price. */
  totalMinor: number | null;
  holdUntil: string | null;
  reason: string | null;
  change: { when: string; amount: string; holdUntil: string } | null;
};

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const lira = (minor: number) =>
  `${new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(minor / 100)} TL`;

/** "2026-12-12T06:00" → "12.12.2026 06:00". */
export const formatWallTime = (wall: string) =>
  `${wall.slice(8, 10)}.${wall.slice(5, 7)}.${wall.slice(0, 4)} ${wall.slice(11, 16)}`;

type Copy = { subject: string; lines: string[] };

const summary = (d: BookingEmailData) =>
  [d.activityName, d.when, d.amount, ...(d.totalMinor !== null ? [lira(d.totalMinor)] : [])].join(' · ');
const changeSummary = (d: BookingEmailData) =>
  d.change ? `${d.activityName} · ${d.change.when} · ${d.change.amount}` : '';
const reasonLine = (d: BookingEmailData) => (d.reason ? [`Gerekçe: ${d.reason}`] : []);

/** Copy per action; null = no email for this action. */
function copyFor(action: string, d: BookingEmailData): Copy | null {
  const ref = `No ${d.number}`;
  switch (action) {
    case 'booking.created':
      return {
        subject: `Yeni randevu talebi — ${ref}`,
        lines: [
          `${d.agencyName} acentesi randevu talebi gönderdi.`,
          summary(d),
          ...(d.holdUntil ? [`Talep ${d.holdUntil} saatine kadar onaylanmazsa düşer ve yer serbest kalır.`] : []),
        ],
      };
    case 'booking.change_requested':
      return {
        subject: `Değişiklik talebi — ${ref}`,
        lines: [
          `${d.agencyName} acentesi ${ref} numaralı randevuyu değiştirmek istiyor.`,
          `Mevcut: ${summary(d)}`,
          `İstenen: ${changeSummary(d)}`,
          ...(d.change
            ? [`${d.change.holdUntil} saatine kadar karar verilmezse talep düşer; randevu olduğu gibi kalır.`]
            : []),
        ],
      };
    case 'booking.confirmed':
      return {
        subject: `Randevunuz onaylandı — ${ref}`,
        lines: [`${d.providerName} randevunuzu onayladı.`, summary(d)],
      };
    case 'booking.rejected':
      return {
        subject: `Randevu talebiniz reddedildi — ${ref}`,
        lines: [`${d.providerName} randevu talebinizi reddetti.`, summary(d), ...reasonLine(d)],
      };
    case 'booking.expired':
      return {
        subject: `Randevu talebinizin süresi doldu — ${ref}`,
        lines: [
          `${d.providerName} talebinizi süresi içinde onaylamadığı için talep düştü ve yer serbest bırakıldı.`,
          summary(d),
        ],
      };
    case 'booking.modified':
      return {
        subject: `Randevunuz değiştirildi — ${ref}`,
        lines: [`${d.providerName} randevunuzu güncelledi. Güncel hali:`, summary(d)],
      };
    case 'booking.price_changed':
      return {
        subject: `Randevunuzun tutarı değişti — ${ref}`,
        lines: [`${d.providerName} randevunuzun tutarını güncelledi.`, summary(d)],
      };
    case 'booking.change_approved':
      return {
        subject: `Değişiklik talebiniz onaylandı — ${ref}`,
        lines: [`${d.providerName} değişiklik talebinizi onayladı. Randevunuzun güncel hali:`, summary(d)],
      };
    case 'booking.change_rejected':
      return {
        subject: `Değişiklik talebiniz reddedildi — ${ref}`,
        lines: [
          `${d.providerName} değişiklik talebinizi reddetti. Randevunuz önceki haliyle geçerli:`,
          summary(d),
          ...reasonLine(d),
        ],
      };
    case 'booking.change_expired':
      return {
        subject: `Değişiklik talebinizin süresi doldu — ${ref}`,
        lines: [`Değişiklik talebiniz süresi içinde onaylanmadı. Randevunuz önceki haliyle geçerli:`, summary(d)],
      };
    default:
      return null;
  }
}

/** Cancellation wording depends on who cancelled (the audience is the other party). */
function cancellationCopy(audience: 'PROVIDER' | 'AGENCY', d: BookingEmailData): Copy {
  return audience === 'PROVIDER'
    ? {
        subject: `Randevu iptal edildi — No ${d.number}`,
        lines: [`${d.agencyName} acentesi ${d.number} numaralı randevuyu iptal etti.`, summary(d), ...reasonLine(d)],
      }
    : {
        subject: `Randevunuz iptal edildi — No ${d.number}`,
        lines: [`${d.providerName} randevunuzu iptal etti.`, summary(d), ...reasonLine(d)],
      };
}

export function bookingEmail(
  action: string,
  audience: 'PROVIDER' | 'AGENCY',
  d: BookingEmailData,
): EmailMessage | null {
  const copy = action === 'booking.cancelled' ? cancellationCopy(audience, d) : copyFor(action, d);
  if (!copy) return null;
  const footer = 'Bu e-posta Aktiverno tarafından otomatik gönderildi.';
  return {
    to: d.to,
    subject: `Aktiverno — ${copy.subject}`,
    text: `${copy.lines.join('\n')}\n\nRandevuyu görüntüle: ${d.link}\n\n${footer}\n`,
    html:
      copy.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('') +
      `<p><a href="${escapeHtml(d.link)}">Randevuyu görüntüle</a></p>` +
      `<p style="color:#667085">${footer}</p>`,
  };
}

/**
 * Push text for the same events (ADR-0017): the email subject only, which names the booking by its number. No guest,
 * activity or organization names: Expo may see push contents. Null = no push for this action.
 */
export function bookingPush(
  action: string,
  audience: 'PROVIDER' | 'AGENCY',
  d: BookingEmailData,
): { title: string; body: string } | null {
  const copy = action === 'booking.cancelled' ? cancellationCopy(audience, d) : copyFor(action, d);
  return copy ? { title: 'Aktiverno', body: copy.subject } : null;
}
