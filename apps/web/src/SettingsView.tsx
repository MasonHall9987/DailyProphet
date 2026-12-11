import { useState } from 'react';
import { errorText, type Ctx } from './ctx';

const INTERVALS: Array<[number, string]> = [
  [0.25, '15 seconds'],
  [1, '1 minute'],
  [5, '5 minutes'],
  [10, '10 minutes'],
  [15, '15 minutes'],
  [30, '30 minutes'],
  [60, '1 hour'],
  [120, '2 hours'],
  [360, '6 hours'],
];

/** Auto-rotate and the sleep schedule. Every change is saved as soon as it is made. */
export function SettingsView({ ctx }: { ctx: Ctx }) {
  const { state } = ctx;
  const { rotate, sleep } = state;
  const [message, setMessage] = useState<string | null>(null);

  const change = (edit: (s: typeof state) => typeof state) => {
    setMessage(null);
    ctx.update(edit).then(
      () => setMessage('Saved ✓'),
      (e) => setMessage(errorText(e)),
    );
  };
  const setRotate = (patch: Partial<typeof rotate>) => change((s) => ({ ...s, rotate: { ...s.rotate, ...patch } }));
  const setSleep = (patch: Partial<typeof sleep>) => change((s) => ({ ...s, sleep: { ...s.sleep, ...patch } }));

  const intervals = INTERVALS.some(([m]) => m === rotate.minutes)
    ? INTERVALS
    : [...INTERVALS, [rotate.minutes, rotate.minutes < 1 ? `${rotate.minutes * 60} seconds` : `${rotate.minutes} minutes`] as [number, string]].sort((a, b) => a[0] - b[0]);
  const chosen = new Set(rotate.pageIds);

  return (
    <>
      <button className="c-btn c-back" onClick={() => ctx.go('/')}>
        ← Your pages
      </button>

      <section className="c-section">
        <h2>Auto-rotate</h2>
        <label className="c-check">
          <input type="checkbox" checked={rotate.enabled} onChange={(e) => setRotate({ enabled: e.target.checked })} />
          <span>Change the page by itself</span>
        </label>

        {rotate.enabled ? (
          <>
            <label className="c-field">
              <span>Change page every</span>
              <select value={rotate.minutes} onChange={(e) => setRotate({ minutes: Number(e.target.value) })}>
                {intervals.map(([m, label]) => (
                  <option key={m} value={m}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            <div className="c-seg" role="radiogroup" aria-label="Order">
              <button role="radio" aria-checked={rotate.order === 'in-order'} className={rotate.order === 'in-order' ? 'is-on' : ''} onClick={() => setRotate({ order: 'in-order' })}>
                In order
              </button>
              <button role="radio" aria-checked={rotate.order === 'shuffle'} className={rotate.order === 'shuffle' ? 'is-on' : ''} onClick={() => setRotate({ order: 'shuffle' })}>
                Shuffle
              </button>
            </div>

            <h3>Pages that rotate</h3>
            {state.pages.map((p) => (
              <label key={p.id} className="c-check">
                <input
                  type="checkbox"
                  checked={chosen.has(p.id)}
                  onChange={(e) =>
                    setRotate({
                      pageIds: e.target.checked ? [...rotate.pageIds.filter((x) => x !== p.id), p.id] : rotate.pageIds.filter((x) => x !== p.id),
                    })
                  }
                />
                <span>{p.name}</span>
              </label>
            ))}
            {rotate.pageIds.length < 2 ? <p className="c-note">Pick at least two pages, or the tablet keeps showing one.</p> : null}
            <p className="c-note">A page turns only once its video has played to the end, so a page can stay a little longer than this.</p>
            {rotate.order === 'in-order' ? <p className="c-note">In order follows the order on the pages list (use the arrows there).</p> : null}
          </>
        ) : (
          <p className="c-note">Off: the tablet keeps showing the page you last sent with &ldquo;Show on tablet&rdquo;.</p>
        )}
      </section>

      <section className="c-section">
        <h2>Sleep</h2>
        <label className="c-check">
          <input type="checkbox" checked={sleep.enabled} onChange={(e) => setSleep({ enabled: e.target.checked })} />
          <span>Turn the screen off at night</span>
        </label>
        {sleep.enabled ? (
          <div className="c-times">
            <label className="c-field">
              <span>Screen off at</span>
              <input type="time" value={sleep.off} onChange={(e) => e.target.value && setSleep({ off: e.target.value })} />
            </label>
            <label className="c-field">
              <span>Screen on at</span>
              <input type="time" value={sleep.on} onChange={(e) => e.target.value && setSleep({ on: e.target.value })} />
            </label>
          </div>
        ) : null}
        <p className="c-note">Uses the tablet&rsquo;s own clock.</p>
      </section>

      {message ? <p className="c-note" role="status">{message}</p> : null}
    </>
  );
}
