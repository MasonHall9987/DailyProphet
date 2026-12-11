import { LAYOUTS, resolveText, validateState, type PaperState } from '@dp/paper';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getLibrary, getState, resolveVideos, type LibraryVideo } from './api';
import { currentSlot, type ShuffleDeck } from './rotation';

/** Each half of a page turn: the old page swings away, then the new one swings in. */
const TURN_HALF_MS = 450;
/** The dark desk the page turns over. */
const DESK = '#2b1d10';

type Turn = 'idle' | 'out' | 'in';

function Display() {
  const [state, setState] = useState<PaperState | null>(null);
  const [library, setLibrary] = useState<LibraryVideo[]>([]);
  /** The page that should be on screen now, from the clock. */
  const [targetId, setTargetId] = useState<string | null>(null);
  /** The page that is mounted. Only this page's videos play; it follows the target through a fade. */
  const [shownId, setShownId] = useState<string | null>(null);
  const [turn, setTurn] = useState<Turn>('idle');
  const deck = useRef<ShuffleDeck | null>(null);
  const shownRef = useRef<string | null>(null);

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
    const tick = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      const slot = currentSlot(state, now, deck);
      setTargetId(slot.pageId);
      if (slot.nextAt !== null) timer = window.setTimeout(tick, Math.max(slot.nextAt - now, 0) + 50);
    };
    tick();
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [state]);

  // Turn the page: the old one swings away, the new one is mounted and swings in. Only one
  // page (and so one set of videos) is mounted at a time. The first page appears without a turn.
  useEffect(() => {
    if (targetId === null) return;
    if (targetId === shownRef.current) {
      setTurn('idle'); // the target flipped back mid-turn
      return;
    }
    if (shownRef.current === null) {
      shownRef.current = targetId;
      setShownId(targetId);
      return;
    }
    setTurn('out');
    let done: number | undefined;
    const swap = window.setTimeout(() => {
      shownRef.current = targetId;
      setShownId(targetId);
      setTurn('in');
      done = window.setTimeout(() => setTurn('idle'), TURN_HALF_MS);
    }, TURN_HALF_MS);
    return () => {
      window.clearTimeout(swap);
      window.clearTimeout(done);
    };
  }, [targetId]);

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
  // If the mounted page was deleted before the fade ends, show what should be on instead.
  const page = state.pages.find((p) => p.id === shownId) ?? state.pages.find((p) => p.id === targetId) ?? state.pages[0];
  const layout = page && LAYOUTS.find((l) => l.id === page.layoutId);
  if (!page || !layout) return null;
  return (
    <div style={{ width: '100%', height: '100%', background: DESK, perspective: '2200px', overflow: 'hidden' }}>
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          transformOrigin: 'left center',
          backfaceVisibility: 'hidden',
          willChange: turn === 'idle' ? undefined : 'transform',
          animation:
            turn === 'idle' ? undefined : `dp-turn-${turn} ${TURN_HALF_MS}ms ${turn === 'out' ? 'ease-in' : 'ease-out'} both`,
        }}
      >
        <layout.Component key={page.id} text={resolveText(layout, page)} videos={resolveVideos(page, library)} />
        {turn === 'idle' ? null : (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              background: 'linear-gradient(90deg, rgba(20,10,0,0.15), rgba(20,10,0,0.85))',
              animation: `dp-shade-${turn} ${TURN_HALF_MS}ms ${turn === 'out' ? 'ease-in' : 'ease-out'} both`,
            }}
          />
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Display />
  </StrictMode>,
);
