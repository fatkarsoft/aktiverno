/**
 * Capacity arithmetic over time ranges (BR-CAP-01/06). Framework-independent; ranges are half-open [start, end) in ms.
 */
export type Window = { start: number; end: number; quantity: number };

/** Highest total quantity of `windows` that is simultaneously active at any instant inside [from, to). */
export function peakQuantity(windows: readonly Window[], from = -Infinity, to = Infinity): number {
  const events: [number, number][] = [];
  for (const w of windows) {
    const start = Math.max(w.start, from);
    const end = Math.min(w.end, to);
    if (start < end) events.push([start, w.quantity], [end, -w.quantity]);
  }
  // Ends before starts at the same instant: [a, b) and [b, c) do not overlap.
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let current = 0;
  let peak = 0;
  for (const [, delta] of events) {
    current += delta;
    peak = Math.max(peak, current);
  }
  return peak;
}
