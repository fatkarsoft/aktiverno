/**
 * Customer phone numbers (owner request 2026-12-20): Turkish numbers in any common spelling (0555 111 22 33,
 * 555 111 2233, +90 555 111 22 33, 0090…) and international numbers with a country code (+49 30 1234567, 0049…).
 * Returns the number written one way — `+90 555 111 22 33` for Turkey, `+<digits>` otherwise — or null when it is not a
 * phone number. A copy of src/shared/phone.ts (the server's rule); tests/spikes/phone.test.ts keeps them equal.
 */
export function formatPhone(raw: string): string | null {
  const text = raw.trim();
  if (!/^[+0-9 ()./-]+$/.test(text)) return null;
  // A plus sign only at the start.
  if (text.lastIndexOf('+') > 0) return null;
  let digits = text.replace(/\D/g, '');
  let international = text.startsWith('+');
  if (!international && digits.startsWith('00')) {
    digits = digits.slice(2);
    international = true;
  }
  if (!international) {
    // National Turkish number: 0 + 10 digits, or the 10 digits alone.
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    if (digits.length !== 10) return null;
    digits = '90' + digits;
  }
  if (digits.startsWith('90')) {
    const national = digits.slice(2);
    // Turkish numbers: 10 digits; landlines 2xx–4xx, mobiles 5xx, 850 and 444 service numbers start with 8 or 4.
    if (national.length !== 10 || !/^[2-58]/.test(national)) return null;
    return `+90 ${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6, 8)} ${national.slice(8)}`;
  }
  // Other countries: E.164, a country code not starting with 0, at most 15 digits.
  if (digits.length < 8 || digits.length > 15 || digits.startsWith('0')) return null;
  return '+' + digits;
}
