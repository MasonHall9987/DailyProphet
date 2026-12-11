import { LAYOUTS, resolveText, validateState, type PaperState } from '@dp/paper';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getLibrary, getState, putState, resolveVideos, type LibraryVideo } from './api';
import { VideoPicker } from './VideoPicker';
import './control.css';

function Control() {
  const [state, setState] = useState<PaperState | null>(null);
  const [library, setLibrary] = useState<LibraryVideo[]>([]);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    getState().then(setState);
    getLibrary().then(setLibrary);
  }, []);

  if (!state) return <p className="c-loading">Loading…</p>;
  const layout = LAYOUTS.find((l) => l.id === state.layoutId) ?? LAYOUTS[0];
  if (!layout) return null;

  const edit = (next: PaperState) => {
    setState(validateState(next, LAYOUTS));
    setSent(false);
  };
  const text = resolveText(layout, state);

  return (
    <main className="c-root">
      <h1 className="c-title">The Daily Prophet</h1>

      <nav className="c-layouts">
        {LAYOUTS.map((l) => (
          <button
            key={l.id}
            className={l.id === layout.id ? 'is-on' : ''}
            onClick={() => edit({ ...state, layoutId: l.id })}
          >
            {l.name}
          </button>
        ))}
      </nav>

      <div className="c-preview">
        <layout.Component text={text} videos={resolveVideos(state, layout.id, library)} />
      </div>

      <VideoPicker
        layout={layout}
        state={state}
        library={library}
        onLibrary={setLibrary}
        onPick={(frameId, videoId) => {
          const picks = { ...state.frameVideos[layout.id] };
          if (videoId) picks[frameId] = videoId;
          else delete picks[frameId];
          edit({ ...state, frameVideos: { ...state.frameVideos, [layout.id]: picks } });
        }}
      />

      <section className="c-section">
        <h2>Words</h2>
        {layout.textSlots.map((s) => (
          <label key={s.id} className="c-field">
            <span>{s.label}</span>
            {s.multiline ? (
              <textarea
                value={text[s.id]}
                maxLength={s.maxLength}
                rows={3}
                onChange={(e) =>
                  edit({ ...state, text: { ...state.text, [layout.id]: { ...state.text[layout.id], [s.id]: e.target.value } } })
                }
              />
            ) : (
              <input
                value={text[s.id]}
                maxLength={s.maxLength}
                onChange={(e) =>
                  edit({ ...state, text: { ...state.text, [layout.id]: { ...state.text[layout.id], [s.id]: e.target.value } } })
                }
              />
            )}
          </label>
        ))}
      </section>

      <section className="c-section">
        <h2>Sleep</h2>
        <label className="c-check">
          <input
            type="checkbox"
            checked={state.sleep.enabled}
            onChange={(e) => edit({ ...state, sleep: { ...state.sleep, enabled: e.target.checked } })}
          />
          <span>Turn the screen off at night</span>
        </label>
        {state.sleep.enabled ? (
          <div className="c-times">
            <label className="c-field">
              <span>Screen off at</span>
              <input
                type="time"
                value={state.sleep.off}
                onChange={(e) => edit({ ...state, sleep: { ...state.sleep, off: e.target.value } })}
              />
            </label>
            <label className="c-field">
              <span>Screen on at</span>
              <input
                type="time"
                value={state.sleep.on}
                onChange={(e) => edit({ ...state, sleep: { ...state.sleep, on: e.target.value } })}
              />
            </label>
          </div>
        ) : null}
        <p className="c-note">Uses the tablet&rsquo;s own clock. Saved with &ldquo;Show on tablet&rdquo; below.</p>
      </section>

      <button
        className="c-send"
        onClick={() => putState(state).then(() => setSent(true))}
      >
        {sent ? 'Showing on the tablet ✓' : 'Show on tablet'}
      </button>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Control />
  </StrictMode>,
);
