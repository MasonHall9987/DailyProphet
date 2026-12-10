import { LAYOUTS, resolveText, validateState, type PaperState } from '@dp/paper';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getLibrary, getState, putState, resolveVideos, type LibraryVideo } from './api';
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

      <section className="c-section">
        <h2>Videos</h2>
        {layout.frames.map((f) => (
          <div key={f.id} className="c-frame">
            <strong>{f.label}</strong>
            {f.hint ? <small>{f.hint}</small> : null}
            <div className="c-strip">
              {library.map((v) => (
                <button
                  key={v.id}
                  className={state.frameVideos[layout.id]?.[f.id] === v.id ? 'is-on' : ''}
                  onClick={() =>
                    edit({
                      ...state,
                      frameVideos: {
                        ...state.frameVideos,
                        [layout.id]: { ...state.frameVideos[layout.id], [f.id]: v.id },
                      },
                    })
                  }
                >
                  <video src={v.url} muted playsInline preload="metadata" />
                  <span>{v.name}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>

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
