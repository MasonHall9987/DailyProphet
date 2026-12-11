/**
 * What a page made with "Make a new page" remembers between visits: the idea behind it (so words can
 * be rewritten) and the loops still being made for its frames. Kept on this phone, per page; the
 * tablet only knows about the loops themselves.
 */
export interface PendingClip {
  jobId: string;
  frameId: string;
  frameLabel: string;
  /** The picture on the tablet, so a failed loop can be started again. */
  photoId: string;
  seconds: number;
}

export interface MagicPageRecord {
  idea: string;
  layoutName: string;
  clips: PendingClip[];
}

const key = (pageId: string) => `dp-magic-page:${pageId}`;

export function loadMagicPage(pageId: string): MagicPageRecord | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key(pageId)) ?? 'null') as MagicPageRecord | null;
    return raw && typeof raw.idea === 'string' && Array.isArray(raw.clips) ? raw : null;
  } catch {
    return null;
  }
}

export function saveMagicPage(pageId: string, record: MagicPageRecord): void {
  try {
    localStorage.setItem(key(pageId), JSON.stringify(record));
  } catch {
    /* private mode or full: the page still works, it just can't fill its frames by itself */
  }
}

export function forgetMagicPage(pageId: string): void {
  try {
    localStorage.removeItem(key(pageId));
  } catch {
    /* nothing to forget */
  }
}
