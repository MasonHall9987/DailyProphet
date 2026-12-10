import { LAYOUTS, resolveText, validateState, type PaperState } from '@dp/paper';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getLibrary, getState, resolveVideos, type LibraryVideo } from './api';

function Display() {
  const [state, setState] = useState<PaperState | null>(null);
  const [library, setLibrary] = useState<LibraryVideo[]>([]);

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

  if (!state) return null;
  const layout = LAYOUTS.find((l) => l.id === state.layoutId) ?? LAYOUTS[0];
  if (!layout) return null;
  return (
    <layout.Component text={resolveText(layout, state)} videos={resolveVideos(state, layout.id, library)} />
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Display />
  </StrictMode>,
);
