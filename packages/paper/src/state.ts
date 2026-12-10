import type { LayoutDef, PaperState } from './types';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function defaultState(layouts: LayoutDef[]): PaperState {
  const first = layouts[0];
  if (!first) throw new Error('No layouts registered');
  return {
    layoutId: first.id,
    frameVideos: {},
    text: {},
    sleep: { enabled: false, off: '22:30', on: '07:00' },
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Cleans untrusted input into a valid state. Unknown layouts, frames, text slots and
 * over-long text are dropped or trimmed instead of rejected, so a half-valid save
 * from an older page never bricks the display.
 */
export function validateState(raw: unknown, layouts: LayoutDef[]): PaperState {
  const base = defaultState(layouts);
  if (!isRecord(raw)) return base;
  const byId = new Map(layouts.map((l) => [l.id, l]));

  const layoutId =
    typeof raw.layoutId === 'string' && byId.has(raw.layoutId) ? raw.layoutId : base.layoutId;

  const frameVideos: PaperState['frameVideos'] = {};
  if (isRecord(raw.frameVideos)) {
    for (const [lid, frames] of Object.entries(raw.frameVideos)) {
      const layout = byId.get(lid);
      if (!layout || !isRecord(frames)) continue;
      const ids = new Set(layout.frames.map((f) => f.id));
      const clean: Record<string, string> = {};
      for (const [fid, vid] of Object.entries(frames)) {
        if (ids.has(fid) && typeof vid === 'string' && vid.length > 0 && vid.length < 200) {
          clean[fid] = vid;
        }
      }
      frameVideos[lid] = clean;
    }
  }

  const text: PaperState['text'] = {};
  if (isRecord(raw.text)) {
    for (const [lid, slots] of Object.entries(raw.text)) {
      const layout = byId.get(lid);
      if (!layout || !isRecord(slots)) continue;
      const defs = new Map(layout.textSlots.map((s) => [s.id, s]));
      const clean: Record<string, string> = {};
      for (const [sid, value] of Object.entries(slots)) {
        const def = defs.get(sid);
        if (def && typeof value === 'string') clean[sid] = value.slice(0, def.maxLength);
      }
      text[lid] = clean;
    }
  }

  let sleep = base.sleep;
  if (isRecord(raw.sleep)) {
    const { enabled, off, on } = raw.sleep;
    sleep = {
      enabled: enabled === true,
      off: typeof off === 'string' && TIME.test(off) ? off : base.sleep.off,
      on: typeof on === 'string' && TIME.test(on) ? on : base.sleep.on,
    };
  }

  return { layoutId, frameVideos, text, sleep };
}

/** Text for one layout with each slot falling back to its default. */
export function resolveText(layout: LayoutDef, state: PaperState): Record<string, string> {
  const saved = state.text[layout.id] ?? {};
  return Object.fromEntries(layout.textSlots.map((s) => [s.id, saved[s.id] ?? s.default]));
}
