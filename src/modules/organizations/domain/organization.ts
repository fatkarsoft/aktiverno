/** Organization profile rules (FR-ORG-02, ADR-0012). Framework-independent. */
const TURKISH: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', İ: 'i', ö: 'o', ş: 's', ü: 'u' };

/** URL-safe slug from a display name: lower case ASCII, Turkish letters transliterated, words joined by `-`. */
export function slugify(name: string): string {
  const ascii = [...name]
    .map((char) => TURKISH[char] ?? char)
    .join('')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const slug = ascii
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return slug || 'organization';
}
