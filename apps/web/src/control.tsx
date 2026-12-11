import { LAYOUTS, validateState, type PaperState } from '@dp/paper';
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getLibrary, getState, putState, type LibraryVideo } from './api';
import type { Ctx } from './ctx';
import { PageEditor } from './PageEditor';
import { PagesView } from './PagesView';
import { SettingsView } from './SettingsView';
import './control.css';

/** "#/page/abc" -> "/page/abc"; no hash is the pages list. */
const readRoute = () => decodeURIComponent(window.location.hash.replace(/^#/, '')) || '/';

function Control() {
  const [state, setState] = useState<PaperState | null>(null);
  const [library, setLibrary] = useState<LibraryVideo[]>([]);
  const [route, setRoute] = useState(readRoute);
  const [loadError, setLoadError] = useState<string | null>(null);
  const guard = useRef<(() => boolean) | null>(null);
  const shownHash = useRef(window.location.hash);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    getState().then(setState, () => setLoadError("Can't reach the tablet. Check the Wi-Fi, then reload."));
    getLibrary().then(setLibrary, () => undefined);
  }, []);

  // The URL hash is the route, so the phone's Back button works. A view with unsaved work can
  // veto a change; then the old hash is put back and the view stays as it was.
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === shownHash.current) return;
      if (guard.current && !guard.current()) {
        window.location.replace(shownHash.current || '#/');
        return;
      }
      shownHash.current = window.location.hash;
      setRoute(readRoute());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = useCallback((path: string) => {
    window.location.hash = path;
  }, []);
  const setGuard = useCallback((g: (() => boolean) | null) => {
    guard.current = g;
  }, []);

  const update = useCallback((change: (s: PaperState) => PaperState) => {
    const run = queue.current.then(async () => {
      const fresh = await getState();
      const next = validateState(change(fresh), LAYOUTS);
      await putState(next);
      setState(next);
      return next;
    });
    queue.current = run.catch(() => undefined);
    return run;
  }, []);

  if (loadError) return <p className="c-loading">{loadError}</p>;
  if (!state) return <p className="c-loading">Loading…</p>;

  const ctx: Ctx = { state, library, setLibrary, update, go, setGuard };
  const pageId = route.startsWith('/page/') ? route.slice('/page/'.length) : null;

  return (
    <main className="c-root">
      <h1 className="c-title">The Daily Prophet</h1>
      {pageId ? <PageEditor key={pageId} ctx={ctx} pageId={pageId} /> : route === '/settings' ? <SettingsView ctx={ctx} /> : <PagesView ctx={ctx} />}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Control />
  </StrictMode>,
);
