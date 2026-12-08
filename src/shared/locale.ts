/**
 * Platform locale (ADR-0012): Aktiverno serves Turkey only — Turkish UI, Europe/Istanbul time, Turkish lira.
 * Kept as constants (not per-organization settings) so a later extension only touches this file and its callers.
 */
export const TIME_ZONE = 'Europe/Istanbul';
export const CURRENCY = 'TRY';
export const LOCALE = 'tr';
