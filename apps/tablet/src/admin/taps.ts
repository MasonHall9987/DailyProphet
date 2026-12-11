/** The secret way into the admin screen: this many taps on the corner, close together. */
export const TAPS_NEEDED = 5;
export const TAP_WINDOW_MS = 4000;

/**
 * Records a tap at `now`. Taps older than the window are forgotten; once enough recent taps
 * have piled up, `open` is true and the count starts over.
 */
export function registerTap(times: number[], now: number): { times: number[]; open: boolean } {
  const recent = [...times.filter((t) => now - t <= TAP_WINDOW_MS), now];
  return recent.length >= TAPS_NEEDED ? { times: [], open: true } : { times: recent, open: false };
}
