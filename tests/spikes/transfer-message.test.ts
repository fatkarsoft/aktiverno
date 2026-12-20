import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { transferMessage, whatsAppShareLink } from '../../src/shared/transfer-message';

const labels = {
  title: 'Transfer bilgisi',
  number: 'Randevu no',
  activity: 'Aktivite',
  when: 'Tarih',
  customer: 'Müşteri',
  phone: 'Telefon',
  pickup: 'Alınış yeri',
  vehicles: 'Araç',
  people: 'Kişi',
  notes: 'Açıklama',
};
const booking = {
  number: 1093,
  activityName: 'ATV Safari',
  start: '2026-12-21T09:00',
  end: '2026-12-21T10:30',
  leadGuestName: 'Mustafa Çelik',
  leadGuestPhone: '+90 538 216 22 94',
  pickupPlace: 'Kaya Otel, Göreme',
  units: 2,
  participants: 4,
  notes: '  Doğum günü sürprizi ',
};

describe('transfer WhatsApp message', () => {
  it('lists the customer details for the driver', () => {
    expect(transferMessage(booking, labels)).toBe(
      [
        '*Transfer bilgisi*',
        'Randevu no: 1093',
        'Aktivite: ATV Safari',
        'Tarih: 21.12.2026 09:00–10:30',
        'Müşteri: Mustafa Çelik',
        'Telefon: +90 538 216 22 94',
        'Alınış yeri: Kaya Otel, Göreme',
        'Araç: 2 · Kişi: 4',
        'Açıklama: Doğum günü sürprizi',
      ].join('\n'),
    );
  });

  it('leaves out empty parts and opens WhatsApp without a recipient', () => {
    const text = transferMessage({ ...booking, units: 0, notes: null }, labels);
    expect(text).toContain('\nKişi: 4');
    expect(text).not.toContain('Açıklama');
    const link = whatsAppShareLink('a&b\nç');
    expect(link).toBe('https://wa.me/?text=a%26b%0A%C3%A7');
  });

  it('keeps the app copy identical', () => {
    expect(readFileSync('mobile/src/lib/transfer-message.ts', 'utf8')).toBe(
      readFileSync('src/shared/transfer-message.ts', 'utf8'),
    );
  });
});
