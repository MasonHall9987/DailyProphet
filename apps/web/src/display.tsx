import { LAYOUTS, resolveText, validateState, type PaperState } from '@dp/paper';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getLibrary, getState, resolveVideos, type LibraryVideo } from './api';
import { currentSlot, type ShuffleDeck } from './rotation';

/** Length of the fade out (and back in) between pages. */
const FADE_MS = 400;
/** Paper colour the page fades through. */
const PAPER = '#e6d8b8';

function Display() {
  const [state, setState] = useState<PaperState | null>(null);
  const [library, setLibrary] = useState<LibraryVideo[]>([]);
  /** The page that should be on screen now, from the clock. */
  const [targetId, setTargetId] = useState<string | null>(null);
  /** The page that is mounted. Only this page's videos play; it follows the target through a fade. */
  const [shownId, setShownId] = useState<string | null>(null);
  const [faded, setFaded] = useState(false);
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

  // Fade out, swap the page, fade in. The first page appears without a fade.
  useEffect(() => {
    if (targetId === null) return;
    if (targetId === shownRef.current) {
      setFaded(false); // the target flipped back mid-fade
      return;
    }
    if (shownRef.current === null) {
      shownRef.current = targetId;
      setShownId(targetId);
      return;
    }
    setFaded(true);
    const t = window.setTimeout(() => {
      shownRef.current = targetId;
      setShownId(targetId);
      setFaded(false);
    }, FADE_MS);
    return () => window.clearTimeout(t);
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
    <div style={{ width: '100%', height: '100%', background: PAPER }}>
      <div style={{ width: '100%', height: '100%', opacity: faded ? 0 : 1, transition: `opacity ${FADE_MS}ms ease-in-out` }}>
        <layout.Component key={page.id} text={resolveText(layout, page)} videos={resolveVideos(page, library)} />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Display />
  </StrictMode>,
);
