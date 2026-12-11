import type { PaperState } from '@dp/paper';

/** What to show right now, and when to look again (epoch ms; null = never, no rotation). */
export interface Slot {
  pageId: string;
  nextAt: number | null;
}

/** The pages that rotate, in order, if rotation is on and there are at least two of them. */
export function rotationList(state: PaperState): string[] | null {
  if (!state.rotate.enabled) return null;
  const known = new Set(state.pages.map((p) => p.id));
  const list = state.rotate.pageIds.filter((id) => known.has(id));
  return list.length >= 2 ? list : null;
}

export const intervalMs = (state: PaperState) => state.rotate.minutes * 60_000;

/** Whole intervals since the anchor; never negative (a tablet clock a little behind the phone's). */
export function stepsSince(state: PaperState, now: number): number {
  return Math.max(0, Math.floor((now - state.showing.since) / intervalMs(state)));
}

function nextSwitch(state: PaperState, steps: number): number {
  return state.showing.since + (steps + 1) * intervalMs(state);
}

/**
 * A shuffled run of pages, dealt lazily. It starts with the anchor page (already on screen),
 * deals the rest of the rotation, then deals whole rounds, so each page shows once per round
 * and never twice in a row.
 */
export class ShuffleDeck {
  private readonly seq: string[];
  constructor(
    readonly key: string,
    private readonly anchor: string,
    private readonly list: string[],
    private readonly rng: () => number = Math.random,
  ) {
    this.seq = [anchor];
    this.deal(list.filter((id) => id !== anchor));
  }

  private deal(ids: string[]) {
    const deck = [...ids];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j]!, deck[i]!];
    }
    // Never the same page twice in a row across a round boundary.
    const last = this.seq[this.seq.length - 1];
    if (deck.length > 1 && deck[0] === last) [deck[0], deck[1]] = [deck[1]!, deck[0]!];
    this.seq.push(...deck);
  }

  at(step: number): string {
    while (this.seq.length <= step) this.deal(this.list);
    return this.seq[step]!;
  }
}

export function deckKey(state: PaperState, list: string[]): string {
  return `${state.showing.pageId}|${state.showing.since}|${state.rotate.minutes}|${list.join(',')}`;
}

/**
 * Picks the page for `now`. In order, the position comes straight from the clock and the
 * anchor, so a reload, reboot or sleep/wake lands on the right page. Shuffle uses `deck`
 * (kept by the caller between calls; replaced when the rotation changes).
 */
export function currentSlot(state: PaperState, now: number, deck: { current: ShuffleDeck | null }): Slot {
  const list = rotationList(state);
  if (!list) return { pageId: state.showing.pageId, nextAt: null };
  const steps = stepsSince(state, now);
  return { pageId: pageAtStep(state, list, steps, deck), nextAt: nextSwitch(state, steps) };
}

/**
 * The page shown at the given step of the rotation, counting the anchor page as step 0. Used
 * with the clock (above) and by the display, which moves on one step whenever a page's
 * video has finished, so pages may run a little past their slot.
 */
export function pageAtStep(state: PaperState, list: string[], steps: number, deck: { current: ShuffleDeck | null }): string {
  const anchor = state.showing.pageId;
  if (state.rotate.order === 'shuffle') {
    const key = deckKey(state, list);
    if (!deck.current || deck.current.key !== key) deck.current = new ShuffleDeck(key, anchor, list);
    return deck.current.at(steps);
  }
  const start = list.indexOf(anchor);
  if (start >= 0) return list[(start + steps) % list.length]!;
  // The shown page isn't in the rotation: it stays for one interval, then the list begins.
  return steps === 0 ? anchor : list[(steps - 1) % list.length]!;
}

/** What changes the rotation's sequence: the anchor, the interval, the order or the pages in it. */
export function rotationKey(state: PaperState, list: string[]): string {
  return `${deckKey(state, list)}|${state.rotate.order}`;
}

/** One line for the control page, e.g. "Rotating 4 pages every 10 min (shuffle)". */
export function describeRotation(state: PaperState): string {
  const list = rotationList(state);
  const showing = state.pages.find((p) => p.id === state.showing.pageId);
  if (!list) return `Showing: ${showing?.name ?? '—'}`;
  const m = state.rotate.minutes;
  const every = m < 1 ? `${m * 60} s` : m % 60 === 0 ? `${m / 60} h` : `${m} min`;
  return `Rotating ${list.length} pages every ${every} (${state.rotate.order === 'shuffle' ? 'shuffle' : 'in order'})`;
}
