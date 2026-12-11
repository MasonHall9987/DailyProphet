import { LAYOUTS, resolveText, validateState, type PaperState } from '@dp/paper';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getLibrary, getState, resolveVideos, type LibraryVideo } from './api';
import { PageSlot, type TurnHandle } from './pageTurn';
import { currentSlot, type ShuffleDeck } from './rotation';

/** Shown only before the first page appears. */
const DESK = '#2b1d10';

/** The next page is mounted this long before the switch, so its videos are already playing under the current page. */
const PRELOAD_MS = 5000;
/** Never hold a turn longer than this waiting for the new page's videos to be ready. */
const READY_TIMEOUT_MS = 2500;

type Phase = 'idle' | 'waiting' | 'turning';
/** Two stacked sheets. The one at `top` is the live page; the other holds the page lying under it. */
interface Layers {
  ids: [string | null, string | null];
  top: 0 | 1;
}

function useViewport() {
  const read = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const onResize = () => setSize(read());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

function Display() {
  const [state, setState] = useState<PaperState | null>(null);
  const [library, setLibrary] = useState<LibraryVideo[]>([]);
  /** The page that should be on screen now, from the clock. */
  const [targetId, setTargetId] = useState<string | null>(null);
  /** The page that comes next, set shortly before the switch so it can be mounted and playing underneath. */
  const [upcomingId, setUpcomingId] = useState<string | null>(null);
  const [layers, setLayers] = useState<Layers>({ ids: [null, null], top: 0 });
  const [phase, setPhase] = useState<Phase>('idle');
  const deck = useRef<ShuffleDeck | null>(null);
  const slots = useRef<Array<TurnHandle | null>>([null, null]);
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const { w, h } = useViewport();

  useEffect(() => {
    getState().then(setState);
    getLibrary().then(setLibrary);
    const es = new EventSource('/api/events');
    es.onmessage = (e) => {
      setState(validateState(JSON.parse(e.data), LAYOUTS));
      getLibrary().then(setLibrary);
    };
    return () => es.close();
  }, []);

  // Work out the page from the clock, and wake up at the next switch. Redone when the state
  // changes (SSE) and when the page becomes visible again after the screen slept.
  useEffect(() => {
    if (!state) return;
    let timer: number | undefined;
    let preload: number | undefined;
    const tick = () => {
      window.clearTimeout(timer);
      window.clearTimeout(preload);
      const now = Date.now();
      const slot = currentSlot(state, now, deck);
      setTargetId(slot.pageId);
      setUpcomingId(null);
      if (slot.nextAt === null) return;
      timer = window.setTimeout(tick, Math.max(slot.nextAt - now, 0) + 50);
      const next = currentSlot(state, slot.nextAt + 50, deck).pageId;
      if (next === slot.pageId) return;
      const lead = slot.nextAt - now - PRELOAD_MS;
      if (lead <= 0) setUpcomingId(next);
      else preload = window.setTimeout(() => setUpcomingId(next), lead);
    };
    tick();
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(preload);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [state]);

  // Decide what is mounted. The live page sits on top; the page that comes next is mounted
  // underneath before it is needed. The first page after a reload appears without a turn.
  useEffect(() => {
    if (!state || targetId === null || phase === 'turning') return;
    const known = (id: string | null) => id !== null && state.pages.some((p) => p.id === id);
    const { ids, top } = layers;
    const live = ids[top];
    const under = ids[1 - top];
    const put = (liveId: string | null, underId: string | null) =>
      setLayers((l) => {
        const next: [string | null, string | null] = [l.ids[0], l.ids[1]];
        next[l.top] = liveId;
        next[1 - l.top] = underId;
        return { ids: next, top: l.top };
      });
    if (!known(live)) {
      put(targetId, null);
      return;
    }
    if (live === targetId) {
      const want = upcomingId !== null && upcomingId !== live && known(upcomingId) ? upcomingId : null;
      if (under !== want) put(live, want);
      if (phase === 'waiting') setPhase('idle'); // the target flipped back before the turn began
      return;
    }
    if (under !== targetId) {
      put(live, targetId);
      return;
    }
    if (phase === 'idle') setPhase('waiting');
  }, [state, targetId, upcomingId, layers, phase]);

  // Turn the page once the page underneath has its videos ready (at once if it was mounted early).
  useEffect(() => {
    if (phase !== 'waiting') return;
    let poll: number | undefined;
    const started = Date.now();
    const go = () => {
      const { top } = layersRef.current;
      const under = slots.current[1 - top];
      const lid = slots.current[top];
      if (!under || !lid) return;
      if (!under.ready() && Date.now() - started < READY_TIMEOUT_MS) {
        poll = window.setTimeout(go, 80);
        return;
      }
      setPhase('turning');
      lid.turn().then(() => {
        // The page that was underneath is now the live one; the turned sheet is emptied.
        setLayers((l) => {
          const ids: [string | null, string | null] = [l.ids[0], l.ids[1]];
          ids[l.top] = null;
          return { ids, top: (1 - l.top) as 0 | 1 };
        });
        setPhase('idle');
      });
    };
    go();
    return () => window.clearTimeout(poll);
  }, [phase]);

  // After the screen has been off (the sleep schedule) the browser may leave the looping
  // videos paused; start them again as soon as the page is visible.
  useEffect(() => {
    const resume = () => {
      if (!document.hidden) document.querySelectorAll('video').forEach((v) => void v.play().catch(() => undefined));
    };
    document.addEventListener('visibilitychange', resume);
    return () => document.removeEventListener('visibilitychange', resume);
  }, []);

  if (!state) return null;
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', background: DESK, overflow: 'hidden' }}>
      {([0, 1] as const).map((i) => {
        const page = state.pages.find((p) => p.id === layers.ids[i]);
        const layout = page && LAYOUTS.find((l) => l.id === page.layoutId);
        return (
          <PageSlot key={i} ref={(el) => void (slots.current[i] = el)} w={w} h={h} z={i === layers.top ? 2 : 1}>
            {page && layout ? (
              <layout.Component key={page.id} text={resolveText(layout, page)} videos={resolveVideos(page, library)} />
            ) : null}
          </PageSlot>
        );
      })}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Display />
  </StrictMode>,
);
