import { LAYOUTS, resolveText, validateState, type PaperState } from '@dp/paper';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getLibrary, getState, resolveVideos, type LibraryVideo } from './api';
import { PageSlot, type TurnHandle } from './pageTurn';
import { intervalMs, pageAtStep, rotationKey, rotationList, stepsSince, type ShuffleDeck } from './rotation';

/** Shown only before the first page appears. */
const DESK = '#2b1d10';

/** The next page is mounted this long before the switch, so its videos are already playing under the current page. */
const PRELOAD_MS = 5000;
/** Never hold a turn longer than this waiting for the new page's videos to be ready. */
const READY_TIMEOUT_MS = 2500;
/** Never keep a page longer than this past its time waiting for its video to reach the end. */
const MAX_LOOP_WAIT_MS = 60_000;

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
  /** Where the display is in the rotation; `key` changes when Mom changes the rotation or shows a page. */
  const seq = useRef<{ key: string; step: number } | null>(null);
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

  // Which page should be live. Without rotation it is the page last sent. When the rotation
  // starts or changes (or Mom shows a page), the position comes from the clock, so a reload
  // lands about right; after that the display moves on one step at a time (below).
  useEffect(() => {
    if (!state) return;
    const list = rotationList(state);
    if (!list) {
      seq.current = null;
      setTargetId(state.showing.pageId);
      setUpcomingId(null);
      return;
    }
    const key = rotationKey(state, list);
    if (seq.current?.key !== key) {
      seq.current = { key, step: stepsSince(state, Date.now()) };
      setUpcomingId(null);
    }
    setTargetId(pageAtStep(state, list, seq.current.step, deck));
  }, [state]);

  // Move on once the live page has had its time AND its video has played to the end of its
  // loop, so a page never turns in the middle of a clip. The next page is mounted underneath
  // a little early so its videos are ready.
  const liveId = layers.ids[layers.top];
  useEffect(() => {
    const s = seq.current;
    const list = state ? rotationList(state) : null;
    if (!state || !list || !s || phase !== 'idle' || liveId === null || liveId !== targetId) return;
    const next = pageAtStep(state, list, s.step + 1, deck);
    const every = intervalMs(state);
    let poll: number | undefined;
    const advance = () => {
      if (seq.current?.key !== s.key) return;
      seq.current = { key: s.key, step: s.step + 1 };
      setTargetId(next);
    };
    const preload = window.setTimeout(() => setUpcomingId(next), Math.max(every - PRELOAD_MS, 0));
    const due = window.setTimeout(() => {
      const started = Date.now();
      let lastT: number | null = null;
      const check = () => {
        const info = slots.current[layersRef.current.top]?.loop() ?? null;
        if (!info || Date.now() - started > MAX_LOOP_WAIT_MS) return advance();
        // At the very end, or it has just gone round to the start again.
        if (info.remaining <= 0.05 || (lastT !== null && info.t < lastT - 0.25)) return advance();
        lastT = info.t;
        poll = window.setTimeout(check, Math.min(Math.max(info.remaining * 1000 - 40, 15), 500));
      };
      check();
    }, every);
    return () => {
      window.clearTimeout(preload);
      window.clearTimeout(due);
      window.clearTimeout(poll);
    };
  }, [state, liveId, targetId, phase]);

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
      // The new page's videos start from their first frame as it is uncovered, so each one
      // plays through before the page can turn again.
      under.restart();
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
