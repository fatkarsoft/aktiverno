import { siWhatsapp } from 'simple-icons';

/**
 * WhatsApp mark from simple-icons (CC0 data; the mark itself is WhatsApp's trademark, used as-is in its brand green to
 * label a "send with WhatsApp" action, per the brand guidelines linked from simple-icons). Decorative: the button text
 * names the action.
 */
export function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className} fill={`#${siWhatsapp.hex}`}>
      <path d={siWhatsapp.path} />
    </svg>
  );
}
