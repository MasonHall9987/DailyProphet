import { LAYOUTS, MAX_PAGES, newPage, type LayoutDef, type SavedPage } from '@dp/paper';
import { useEffect, useState } from 'react';
import { errorText, type Ctx } from './ctx';
import { currentSlot, describeRotation, rotationList } from './rotation';

/** A small picture of a page. Videos are left out so a long list stays light. */
function Thumb({ page, layout }: { page: SavedPage; layout: LayoutDef }) {
  const text = Object.fromEntries(layout.textSlots.map((s) => [s.id, page.text[s.id] ?? s.default]));
  return (
    <div className="c-thumb">
      <layout.Component text={text} videos={{}} />
    </div>
  );
}

/** A name for a new page that isn't already taken: "Wanted Poster", "Wanted Poster 2", … */
function freshName(base: string, pages: SavedPage[]): string {
  const taken = new Set(pages.map((p) => p.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

export function PagesView({ ctx }: { ctx: Ctx }) {
  const { state } = ctx;
  const [choosing, setChoosing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  // The "Showing now" badge follows the clock when pages rotate in order.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  const list = rotationList(state);
  const shuffling = list !== null && state.rotate.order === 'shuffle';
  const onScreen = shuffling ? null : currentSlot(state, now, { current: null }).pageId;
  const rotating = state.rotate.enabled ? new Set(state.rotate.pageIds) : null;

  const run = (job: Promise<unknown>, done?: string) =>
    job.then(
      () => setMessage(done ?? null),
      (e) => setMessage(errorText(e)),
    );

  const show = (id: string) =>
    run(ctx.update((s) => ({ ...s, showing: { pageId: id, since: Date.now() } })), 'Sent to the tablet ✓');

  const toggleRotate = (id: string, on: boolean) =>
    run(
      ctx.update((s) => ({
        ...s,
        rotate: { ...s.rotate, pageIds: on ? [...s.rotate.pageIds.filter((x) => x !== id), id] : s.rotate.pageIds.filter((x) => x !== id) },
      })),
    );

  const move = (id: string, by: -1 | 1) =>
    run(
      ctx.update((s) => {
        const ids = [...s.rotate.pageIds];
        const i = ids.indexOf(id);
        const j = i + by;
        if (i < 0 || j < 0 || j >= ids.length) return s;
        [ids[i], ids[j]] = [ids[j]!, ids[i]!];
        return { ...s, rotate: { ...s.rotate, pageIds: ids } };
      }),
    );

  const create = async (layout: LayoutDef) => {
    const page = newPage(layout, freshName(layout.name, state.pages));
    try {
      await ctx.update((s) => ({ ...s, pages: [...s.pages, page] }));
      ctx.go(`/page/${encodeURIComponent(page.id)}`);
    } catch (e) {
      setMessage(errorText(e));
    }
  };

  const orderIndex = (id: string) => state.rotate.pageIds.indexOf(id);

  return (
    <>
      <p className="c-status">{describeRotation(state)}</p>
      <div className="c-bar">
        <button className="c-btn" onClick={() => ctx.go('/settings')}>
          Rotation &amp; sleep
        </button>
        <button className="c-btn is-primary" disabled={state.pages.length >= MAX_PAGES} onClick={() => setChoosing(!choosing)}>
          ＋ New page
        </button>
      </div>

      {choosing ? (
        <section className="c-section c-choose">
          <h2>Which template?</h2>
          <div className="c-layouts">
            {LAYOUTS.map((l) => (
              <button key={l.id} className="c-btn" onClick={() => void create(l)}>
                {l.name}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {message ? <p className="c-note" role="status">{message}</p> : null}

      <h2 className="c-h2">Your pages</h2>
      <ul className="c-cards">
        {state.pages.map((p) => {
          const layout = LAYOUTS.find((l) => l.id === p.layoutId);
          if (!layout) return null;
          const inRotation = rotating?.has(p.id) ?? false;
          const pos = orderIndex(p.id);
          return (
            <li key={p.id} className={`c-card${p.id === onScreen ? ' is-showing' : ''}`}>
              <Thumb page={p} layout={layout} />
              <div className="c-card-body">
                <strong className="c-card-name">{p.name}</strong>
                <span className="c-card-kind">{layout.name}</span>
                {p.id === onScreen ? <span className="c-badge">Showing now</span> : null}
                {inRotation && !shuffling && list ? <span className="c-card-kind">Rotation step {pos + 1}</span> : null}
                <div className="c-card-actions">
                  <button className="c-btn" onClick={() => ctx.go(`/page/${encodeURIComponent(p.id)}`)}>
                    Edit
                  </button>
                  <button className="c-btn is-primary" onClick={() => void show(p.id)}>
                    Show on tablet
                  </button>
                </div>
                {rotating ? (
                  <div className="c-card-rotate">
                    <label className="c-check">
                      <input type="checkbox" checked={inRotation} onChange={(e) => void toggleRotate(p.id, e.target.checked)} />
                      <span>Rotate</span>
                    </label>
                    {inRotation && state.rotate.order === 'in-order' ? (
                      <span className="c-updown">
                        <button aria-label={`Move ${p.name} earlier`} disabled={pos <= 0} onClick={() => void move(p.id, -1)}>
                          ↑
                        </button>
                        <button
                          aria-label={`Move ${p.name} later`}
                          disabled={pos >= state.rotate.pageIds.length - 1}
                          onClick={() => void move(p.id, 1)}
                        >
                          ↓
                        </button>
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
