import { expect, it } from 'vitest';
import { siWhatsapp } from 'simple-icons';
import { whatsApp } from '../../mobile/src/lib/brand-icons';

it('keeps the app brand marks in sync with simple-icons (pnpm mobile:icons)', () => {
  expect(whatsApp).toEqual({ title: siWhatsapp.title, hex: `#${siWhatsapp.hex}`, path: siWhatsapp.path });
});
