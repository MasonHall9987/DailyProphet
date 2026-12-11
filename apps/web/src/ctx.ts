import type { PaperState } from '@dp/paper';
import type { LibraryVideo } from './api';

/** What every control view gets from the router in control.tsx. */
export interface Ctx {
  state: PaperState;
  library: LibraryVideo[];
  setLibrary: (library: LibraryVideo[]) => void;
  /**
   * Applies a change to the tablet's latest saved state and saves it, so two phones can't undo
   * each other. Changes are queued; resolves with what was saved, rejects with a message for Mom.
   */
  update: (change: (state: PaperState) => PaperState) => Promise<PaperState>;
  /** Go to a route like "/" or "/page/ID" (asks the current view's guard first). */
  go: (path: string) => void;
  /** A view with unsaved work registers a guard; return false to stay on the page. */
  setGuard: (guard: (() => boolean) | null) => void;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong. Check the Wi-Fi and try again.';
}
