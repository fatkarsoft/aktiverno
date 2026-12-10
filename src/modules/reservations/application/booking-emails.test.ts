import { describe, expect, it } from 'vitest';
import { bookingEmail, bookingPush, formatWallTime, type BookingEmailData } from './booking-emails';

const data: BookingEmailData = {
  to: 'ops@example.test',
  link: 'https://app.example.test/bookings/b1',
  number: 1042,
  activityName: 'Balon <b>',
  providerName: 'Kapadokya Balon',
  agencyName: 'Gökhan Turizm',
  when: '12.12.2026 06:00–07:00',
  amount: '3 kişi',
  totalMinor: 1_350_000,
  holdUntil: '10.12.2026 02:04',
  reason: 'Hava durumu',
  change: null,
};

describe('booking emails (S9)', () => {
  it('formats wall times', () => {
    expect(formatWallTime('2026-12-12T06:00')).toBe('12.12.2026 06:00');
  });

  it('tells the provider about a new request with its deadline, escaping HTML', () => {
    const mail = bookingEmail('booking.created', 'PROVIDER', data)!;
    expect(mail.subject).toBe('Aktiverno — Yeni randevu talebi — No 1042');
    expect(mail.text).toContain('Gökhan Turizm acentesi randevu talebi gönderdi.');
    expect(mail.text).toContain('13.500 TL');
    expect(mail.text).toContain('10.12.2026 02:04');
    expect(mail.html).toContain('Balon &lt;b&gt;');
    expect(mail.html).not.toContain('<b>');
  });

  it('words cancellations by audience and includes the reason', () => {
    expect(bookingEmail('booking.cancelled', 'PROVIDER', data)!.text).toContain('Gökhan Turizm acentesi 1042 numaralı');
    const toAgency = bookingEmail('booking.cancelled', 'AGENCY', data)!;
    expect(toAgency.subject).toContain('Randevunuz iptal edildi');
    expect(toAgency.text).toContain('Gerekçe: Hava durumu');
  });

  it('describes change requests and decisions', () => {
    const change = {
      when: '13.12.2026 07:00–08:00',
      amount: '4 kişi',
      holdUntil: '11.12.2026 09:00',
    };
    const request = bookingEmail('booking.change_requested', 'PROVIDER', { ...data, change })!;
    // No price for the change: the provider prices it on approval (ADR-0014).
    expect(request.text).toContain('İstenen: Balon <b> · 13.12.2026 07:00–08:00 · 4 kişi');
    expect(request.text).not.toContain('18.000 TL');
    expect(bookingEmail('booking.change_rejected', 'AGENCY', data)!.text).toContain('önceki haliyle geçerli');
  });

  it('leaves the price out while a request is unpriced', () => {
    const created = bookingEmail('booking.created', 'PROVIDER', { ...data, totalMinor: null })!;
    expect(created.text).not.toContain(' TL');
  });

  it('sends nothing for actions without a notification', () => {
    expect(bookingEmail('booking.updated', 'AGENCY', data)).toBeNull();
  });
});

describe('booking pushes (ADR-0017)', () => {
  it('name the booking by number only: no activity, organization, reason or guest data', () => {
    const actions = [
      'booking.created',
      'booking.change_requested',
      'booking.confirmed',
      'booking.rejected',
      'booking.expired',
      'booking.modified',
      'booking.price_changed',
      'booking.change_approved',
      'booking.change_rejected',
      'booking.change_expired',
      'booking.cancelled',
    ];
    for (const action of actions) {
      for (const audience of ['PROVIDER', 'AGENCY'] as const) {
        const push = bookingPush(action, audience, data);
        expect(push?.title).toBe('Aktiverno');
        expect(push?.body).toContain('1042');
        for (const secret of ['Balon', 'Kapadokya', 'Gökhan', 'Hava', 'ops@']) expect(push?.body).not.toContain(secret);
      }
    }
    expect(bookingPush('booking.unknown', 'PROVIDER', data)).toBeNull();
  });
});
