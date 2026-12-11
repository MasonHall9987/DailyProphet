import { LAYOUTS, duplicatePage, isDefaultPage, resolveText, type FrameSlot, type FrameStill, type SavedPage } from '@dp/paper';
import { useEffect, useRef, useState } from 'react';
import { resolveVideos, withoutVideo } from './api';
import { errorText, type Ctx } from './ctx';
import { MagicPagePanel, RewriteButton } from './MagicPagePanel';
import { forgetMagicPage } from './magicPending';
import { VideoPicker } from './VideoPicker';

const sameContent = (a: SavedPage, b: SavedPage) => JSON.stringify(a) === JSON.stringify(b);

export function PageEditor({ ctx, pageId }: { ctx: Ctx; pageId: string }) {
  const saved = ctx.state.pages.find((p) => p.id === pageId);
  const [draft, setDraft] = useState<SavedPage | null>(saved ?? null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Frames whose moving picture is being made, and the frame whose scene is being (re)made.
  const [stills, setStills] = useState<Record<string, FrameStill>>({});
  const [sheet, setSheet] = useState<FrameSlot | null>(null);
  const leaving = useRef(false);
  const dirty = !!draft && !!saved && !sameContent(draft, saved);

  // Leaving with unsaved changes asks first (Back button, the Pages link, closing the tab).
  useEffect(() => {
    ctx.setGuard(() => leaving.current || !dirty || window.confirm('Leave without saving your changes?'));
    return () => ctx.setGuard(null);
  }, [ctx, dirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const layout = draft ? LAYOUTS.find((l) => l.id === draft.layoutId) : undefined;
  if (!draft || !layout) {
    return (
      <>
        <p className="c-status">That page isn&rsquo;t on the tablet any more.</p>
        <button className="c-btn" onClick={() => ctx.go('/')}>
          ← Your pages
        </button>
      </>
    );
  }

  const text = resolveText(layout, draft);
  const edit = (change: Partial<SavedPage>) => setDraft({ ...draft, ...change });
  const setText = (slot: string, value: string) => edit({ text: { ...draft.text, [slot]: value } });

  const leave = (path: string) => {
    leaving.current = true;
    ctx.go(path);
  };

  const work = async (job: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await job();
      if (done) setMessage(done);
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const replaceDraft = (s: { pages: SavedPage[] }) => s.pages.map((p) => (p.id === draft.id ? draft : p));
  const save = () => work(() => ctx.update((s) => ({ ...s, pages: replaceDraft(s) })), 'Saved ✓');
  const saveAndShow = () =>
    work(
      () => ctx.update((s) => ({ ...s, pages: replaceDraft(s), showing: { pageId: draft.id, since: Date.now() } })),
      'Saved and sent to the tablet ✓',
    );

  const duplicate = () =>
    work(async () => {
      const copy = duplicatePage(draft);
      await ctx.update((s) => {
        const i = s.pages.findIndex((p) => p.id === draft.id);
        const pages = [...s.pages];
        pages.splice(i < 0 ? pages.length : i + 1, 0, copy);
        return { ...s, pages };
      });
      leave(`/page/${encodeURIComponent(copy.id)}`);
    });

  const remove = () => {
    if (!window.confirm(`Delete "${draft.name}"? This can't be undone.`)) return;
    void work(async () => {
      await ctx.update((s) => ({ ...s, pages: s.pages.filter((p) => p.id !== draft.id) }));
      forgetMagicPage(draft.id);
      leave('/');
    });
  };

  return (
    <>
      <button className="c-btn c-back" onClick={() => ctx.go('/')}>
        ← Your pages
      </button>

      <label className="c-field">
        <span>Page name</span>
        <input value={draft.name} maxLength={60} onChange={(e) => edit({ name: e.target.value })} />
      </label>
      <p className="c-card-kind">Template: {layout.name}</p>

      <MagicPagePanel
        pageId={draft.id}
        layout={layout}
        draft={draft}
        saved={saved}
        text={text}
        onLibrary={ctx.setLibrary}
        onFill={(frameId, videoId, replaces) =>
          setDraft((d) =>
            d && (!d.frames[frameId] || d.frames[frameId] === replaces) ? { ...d, frames: { ...d.frames, [frameId]: videoId } } : d,
          )
        }
        onWords={(words) => setDraft((d) => d && { ...d, text: { ...d.text, ...words } })}
        onStills={setStills}
        sheet={sheet}
        onSheet={setSheet}
      />

      <div className="c-preview">
        <layout.Component text={text} videos={resolveVideos(draft, ctx.library)} stills={stills} />
      </div>

      <VideoPicker
        layout={layout}
        picks={draft.frames}
        library={ctx.library}
        onLibrary={ctx.setLibrary}
        onMagic={setSheet}
        onPick={(frameId, videoId) => {
          const frames = { ...draft.frames };
          if (videoId) frames[frameId] = videoId;
          else delete frames[frameId];
          edit({ frames });
        }}
        onDeleted={(videoId) => {
          setDraft((d) => d && { ...d, frames: Object.fromEntries(Object.entries(d.frames).filter(([, id]) => id !== videoId)) });
          // The saved pages lose the video too, so nothing points at a file that's gone.
          void ctx.update((s) => withoutVideo(s, videoId)).catch((e) => setMessage(errorText(e)));
        }}
      />

      <section className="c-section">
        <h2>Words</h2>
        {layout.textSlots.map((s) => (
          <label key={s.id} className="c-field">
            <span className="m-fieldhead">
              <span>{s.label}</span>
              <RewriteButton pageId={draft.id} layout={layout} slot={s} text={text} onText={(v) => setText(s.id, v)} />
            </span>
            {s.multiline ? (
              <textarea value={text[s.id]} maxLength={s.maxLength} rows={3} onChange={(e) => setText(s.id, e.target.value)} />
            ) : (
              <input value={text[s.id]} maxLength={s.maxLength} onChange={(e) => setText(s.id, e.target.value)} />
            )}
          </label>
        ))}
      </section>

      {message ? <p className="c-note" role="status">{message}</p> : null}

      <div className="c-actions">
        <button className="c-btn is-primary" disabled={busy} onClick={() => void save()}>
          {dirty ? 'Save' : 'Saved'}
        </button>
        <button className="c-btn is-primary" disabled={busy} onClick={() => void saveAndShow()}>
          Save &amp; show on tablet
        </button>
        <button className="c-btn" disabled={busy} onClick={() => void duplicate()}>
          Duplicate
        </button>
        <button className="c-btn is-danger" disabled={busy || ctx.state.pages.length <= 1 || isDefaultPage(draft)} onClick={remove}>
          Delete
        </button>
      </div>
      {isDefaultPage(draft) ? (
        <p className="c-note">This is the example page for {layout.name}. You can change it, but not delete it.</p>
      ) : null}
    </>
  );
}
