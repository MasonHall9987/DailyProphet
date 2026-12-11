import type { LayoutDef, PaperState, RotateSettings, SavedPage } from './types';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const PAGE_ID = /^[A-Za-z0-9_-]{1,40}$/;

export const MAX_PAGES = 50;
export const MAX_PAGE_NAME = 60;
/** 15 seconds; intervals are kept to whole quarter minutes. */
export const MIN_ROTATE_MINUTES = 0.25;
export const MAX_ROTATE_MINUTES = 1440;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A fresh page id, e.g. "p-lq3x8k2a9f". */
export function newPageId(): string {
  return `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function defaultText(layout: LayoutDef): Record<string, string> {
  return Object.fromEntries(layout.textSlots.map((s) => [s.id, s.default]));
}

/** An empty page for a template: no videos, the template's own words. */
export function newPage(layout: LayoutDef, name: string = layout.name, id: string = newPageId()): SavedPage {
  return { id, name, layoutId: layout.id, frames: {}, text: defaultText(layout) };
}

/**
 * Each template's default page: the starter page whose id is the template's id. It is the example
 * shown when choosing a template, can be changed like any page, but can't be deleted (and is put
 * back if it goes missing).
 */
export function isDefaultPage(page: SavedPage): boolean {
  return page.id === page.layoutId;
}

/** A copy of a page with a new id and "copy" in its name. */
export function duplicatePage(page: SavedPage, id: string = newPageId()): SavedPage {
  const name = `${page.name} copy`.slice(0, MAX_PAGE_NAME);
  return { ...page, id, name, frames: { ...page.frames }, text: { ...page.text } };
}

/** One starter page per template, using the template's id as the page id. */
function starterPages(layouts: LayoutDef[]): SavedPage[] {
  return layouts.map((l) => newPage(l, l.name, l.id));
}

export function defaultState(layouts: LayoutDef[]): PaperState {
  const pages = starterPages(layouts);
  const first = pages[0];
  if (!first) throw new Error('No layouts registered');
  return {
    pages,
    showing: { pageId: first.id, since: 0 },
    rotate: { enabled: false, minutes: 10, order: 'in-order', pageIds: pages.map((p) => p.id) },
    sleep: { enabled: false, off: '22:30', on: '07:00' },
  };
}

function cleanFrames(raw: unknown, layout: LayoutDef): Record<string, string> {
  const clean: Record<string, string> = {};
  if (!isRecord(raw)) return clean;
  const ids = new Set(layout.frames.map((f) => f.id));
  for (const [fid, vid] of Object.entries(raw)) {
    if (ids.has(fid) && typeof vid === 'string' && vid.length > 0 && vid.length < 200) clean[fid] = vid;
  }
  return clean;
}

function cleanText(raw: unknown, layout: LayoutDef): Record<string, string> {
  const clean: Record<string, string> = {};
  if (!isRecord(raw)) return clean;
  const defs = new Map(layout.textSlots.map((s) => [s.id, s]));
  for (const [sid, value] of Object.entries(raw)) {
    const def = defs.get(sid);
    if (def && typeof value === 'string') clean[sid] = value.slice(0, def.maxLength);
  }
  return clean;
}

function cleanPages(raw: unknown, byId: Map<string, LayoutDef>): SavedPage[] {
  const pages: SavedPage[] = [];
  if (!Array.isArray(raw)) return pages;
  const seen = new Set<string>();
  for (const p of raw) {
    if (pages.length >= MAX_PAGES) break;
    if (!isRecord(p)) continue;
    const layout = typeof p.layoutId === 'string' ? byId.get(p.layoutId) : undefined;
    if (!layout || typeof p.id !== 'string' || !PAGE_ID.test(p.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    const name = typeof p.name === 'string' ? p.name.trim().slice(0, MAX_PAGE_NAME) : '';
    pages.push({
      id: p.id,
      name: name || layout.name,
      layoutId: layout.id,
      frames: cleanFrames(p.frames, layout),
      text: cleanText(p.text, layout),
    });
  }
  return pages;
}

/**
 * Turns the original one-page-per-template state (layoutId / frameVideos / text) into saved
 * pages: one per template that has picks or words, keeping the template id as the page id,
 * and showing the page that was live.
 */
function migrate(raw: Record<string, unknown>, layouts: LayoutDef[], byId: Map<string, LayoutDef>) {
  const oldFrames = isRecord(raw.frameVideos) ? raw.frameVideos : {};
  const oldText = isRecord(raw.text) ? raw.text : {};
  const live = typeof raw.layoutId === 'string' && byId.has(raw.layoutId) ? raw.layoutId : layouts[0]!.id;
  const pages: SavedPage[] = [];
  for (const layout of layouts) {
    const frames = cleanFrames(oldFrames[layout.id], layout);
    const text = cleanText(oldText[layout.id], layout);
    const hasData = Object.keys(frames).length > 0 || Object.keys(text).length > 0;
    if (!hasData && layout.id !== live) continue;
    pages.push({ ...newPage(layout, layout.name, layout.id), frames, text: { ...defaultText(layout), ...text } });
  }
  return { pages, live };
}

function cleanRotate(raw: unknown, pageIds: Set<string>, base: RotateSettings): RotateSettings {
  if (!isRecord(raw)) return { ...base, pageIds: base.pageIds.filter((id) => pageIds.has(id)) };
  const minutes =
    typeof raw.minutes === 'number' && Number.isFinite(raw.minutes)
      ? Math.min(MAX_ROTATE_MINUTES, Math.max(MIN_ROTATE_MINUTES, Math.round(raw.minutes * 4) / 4))
      : base.minutes;
  const ids = Array.isArray(raw.pageIds)
    ? [...new Set(raw.pageIds.filter((id): id is string => typeof id === 'string' && pageIds.has(id)))]
    : base.pageIds.filter((id) => pageIds.has(id));
  return {
    enabled: raw.enabled === true,
    minutes,
    order: raw.order === 'shuffle' ? 'shuffle' : 'in-order',
    pageIds: ids,
  };
}

/**
 * Cleans untrusted input into a valid state. Unknown templates, frames, text slots and
 * over-long text are dropped or trimmed instead of rejected, so a half-valid save
 * from an older page never bricks the display. The original one-page state is migrated.
 */
export function validateState(raw: unknown, layouts: LayoutDef[]): PaperState {
  const base = defaultState(layouts);
  if (!isRecord(raw)) return base;
  const byId = new Map(layouts.map((l) => [l.id, l]));

  let pages: SavedPage[];
  let showingId: string | undefined;
  let since = 0;
  let rotateRaw: unknown = raw.rotate;
  let rotateBase = base.rotate;

  if (Array.isArray(raw.pages)) {
    pages = cleanPages(raw.pages, byId);
    if (isRecord(raw.showing)) {
      if (typeof raw.showing.pageId === 'string') showingId = raw.showing.pageId;
      if (typeof raw.showing.since === 'number' && Number.isFinite(raw.showing.since)) since = raw.showing.since;
    }
    if (pages.length === 0) pages = base.pages;
  } else if ('layoutId' in raw || 'frameVideos' in raw || 'text' in raw) {
    const m = migrate(raw, layouts, byId);
    pages = m.pages;
    showingId = m.live;
    rotateRaw = undefined;
    rotateBase = { ...base.rotate, pageIds: pages.map((p) => p.id) };
  } else {
    pages = base.pages;
  }

  // Every template keeps its default page (making room under the page limit if need be).
  for (const layout of layouts) {
    if (pages.some((p) => p.id === layout.id)) continue;
    if (pages.length >= MAX_PAGES) {
      const last = pages.map((p) => isDefaultPage(p)).lastIndexOf(false);
      if (last >= 0) pages.splice(last, 1);
    }
    pages.push(newPage(layout, layout.name, layout.id));
  }

  const ids = new Set(pages.map((p) => p.id));
  const pageId = showingId !== undefined && ids.has(showingId) ? showingId : pages[0]!.id;
  const rotate = cleanRotate(rotateRaw, ids, { ...rotateBase, pageIds: pages.map((p) => p.id) });

  let sleep = base.sleep;
  if (isRecord(raw.sleep)) {
    const { enabled, off, on } = raw.sleep;
    sleep = {
      enabled: enabled === true,
      off: typeof off === 'string' && TIME.test(off) ? off : base.sleep.off,
      on: typeof on === 'string' && TIME.test(on) ? on : base.sleep.on,
    };
  }

  return { pages, showing: { pageId, since }, rotate, sleep };
}

/** Text for one page with each slot falling back to its template default. */
export function resolveText(layout: LayoutDef, page: SavedPage): Record<string, string> {
  return Object.fromEntries(layout.textSlots.map((s) => [s.id, page.text[s.id] ?? s.default]));
}
