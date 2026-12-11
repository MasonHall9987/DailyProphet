import type { LayoutDef, SavedPage, TextSlot } from '@dp/paper';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MAGIC_ERROR_TEXT,
  MagicError,
  getLibrary,
  getMagicBudget,
  getMagicJobs,
  startMagicVideos,
  writeMagicWords,
  type LibraryVideo,
  type MagicBudget,
  type MagicJob,
  type MagicSlot,
} from './api';
import { money } from './magicCommon';
import { loadMagicPage, saveMagicPage, type MagicPageRecord } from './magicPending';

const toSlot = (s: TextSlot): MagicSlot => ({ id: s.id, label: s.label, maxLength: s.maxLength, multiline: !!s.multiline, example: s.default });
const fit = (slots: TextSlot[], text: Record<string, string>) =>
  Object.fromEntries(slots.filter((s) => text[s.id]).map((s) => [s.id, text[s.id]!.slice(0, s.maxLength)]));

const errorOf = (e: unknown) => (e instanceof MagicError ? e.message : MAGIC_ERROR_TEXT.failed);

interface PanelProps {
  pageId: string;
  layout: LayoutDef;
  draft: SavedPage;
  saved: SavedPage | undefined;
  onLibrary: (library: LibraryVideo[]) => void;
  /** Put a finished loop in a frame (only if the frame is still empty). */
  onFill: (frameId: string, videoId: string) => void;
  /** Replace some of the page's words. */
  onWords: (text: Record<string, string>) => void;
}

/**
 * For a page made with "Make a new page": shows how its loops are coming along and drops each into
 * its frame when ready, and lets Mom change the idea and have all the words rewritten.
 * Renders nothing for an ordinary page.
 */
export function MagicPagePanel({ pageId, layout, draft, saved, onLibrary, onFill, onWords }: PanelProps) {
  const [record, setRecord] = useState<MagicPageRecord | null>(() => loadMagicPage(pageId));
  const [jobs, setJobs] = useState<Record<string, MagicJob> | null>(null);
  const [videos, setVideos] = useState<Record<string, LibraryVideo>>({});
  const [budget, setBudget] = useState<MagicBudget | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef({ draft, saved, onFill, onLibrary });
  latest.current = { draft, saved, onFill, onLibrary };

  const keep = useCallback(
    (next: MagicPageRecord) => {
      setRecord(next);
      saveMagicPage(pageId, next);
    },
    [pageId],
  );

  const clips = record?.clips ?? [];
  const waiting = clips.some((c) => jobs?.[c.jobId]?.status !== 'failed');
  // Polling restarts only when the set of loops changes, not on every keystroke in the idea box.
  const clipsKey = clips.map((c) => c.jobId).join();
  const clipsRef = useRef(clips);
  clipsRef.current = clips;

  // A loop that is in the saved page, or whose frame she filled herself, is finished business.
  useEffect(() => {
    if (!record) return;
    const left = record.clips.filter((c) => !saved?.frames[c.frameId]);
    if (left.length !== record.clips.length) keep({ ...record, clips: left });
  }, [record, saved, keep]);

  useEffect(() => {
    if (!clipsKey || !waiting) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const list = await getMagicJobs();
        if (stopped) return;
        setJobs(Object.fromEntries(list.map((j) => [j.id, j])));
        if (list.some((j) => j.status === 'done')) {
          const library = await getLibrary();
          if (stopped) return;
          latest.current.onLibrary(library);
          setVideos(Object.fromEntries(library.map((v) => [v.id, v])));
          for (const c of clipsRef.current) {
            const job = list.find((j) => j.id === c.jobId);
            const video = job?.videoId ? library.find((v) => v.id === job.videoId) : undefined;
            if (video?.status === 'ready' && !latest.current.draft.frames[c.frameId]) latest.current.onFill(c.frameId, video.id);
          }
        }
      } catch {
        /* the tablet is busy for a moment; ask again */
      }
      if (!stopped) timer = setTimeout(() => void tick(), 3000);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [clipsKey, waiting]);

  useEffect(() => {
    getMagicBudget().then(setBudget, () => undefined);
  }, []);

  if (!record) return null;

  const statusOf = (jobId: string, frameId: string): string => {
    const job = jobs?.[jobId];
    if (jobs && !job) return 'failed';
    if (job?.status === 'failed') return 'failed';
    const video = job?.videoId ? videos[job.videoId] : undefined;
    if (job?.status === 'done' && video?.status === 'ready' && draft.frames[frameId] === video.id) return 'ready';
    if (job?.status === 'done') return 'preparing';
    return 'making';
  };

  const retry = async (jobId: string) => {
    const clip = record.clips.find((c) => c.jobId === jobId);
    if (!clip) return;
    setBusy(true);
    setNote(null);
    try {
      const started = await startMagicVideos({
        wish: record.idea,
        seconds: clip.seconds,
        templates: [layout.id],
        clips: [{ photoId: clip.photoId, frameLabel: clip.frameLabel }],
      });
      setBudget(started.budget);
      keep({ ...record, clips: record.clips.map((c) => (c.jobId === jobId ? { ...c, jobId: started.jobIds[0]! } : c)) });
    } catch (e) {
      setNote(errorOf(e));
    } finally {
      setBusy(false);
    }
  };

  const rewriteAll = async () => {
    if (!window.confirm('This replaces all the words on the page, including any changes you made. Go ahead?')) return;
    setBusy(true);
    setNote(null);
    try {
      const w = await writeMagicWords({ idea: record.idea, layoutName: layout.name, slots: layout.textSlots.map(toSlot) });
      onWords(fit(layout.textSlots, w.text));
      setBudget(w.budget);
      setNote('New words written ✓ (Save to keep them)');
    } catch (e) {
      setNote(errorOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="m-panel">
      {clips.length > 0 ? (
        <ul className="m-clips">
          {clips.map((c) => {
            const st = statusOf(c.jobId, c.frameId);
            return (
              <li key={c.jobId}>
                <strong>{c.frameLabel}:</strong>{' '}
                {st === 'making' ? '🦉 making your moving picture… about 2 minutes. It will drop in by itself.' : null}
                {st === 'preparing' ? 'almost ready…' : null}
                {st === 'ready' ? 'moving picture ready ✓ (Save to keep it)' : null}
                {st === 'failed' ? (
                  <>
                    <span className="c-error">
                      {jobs?.[c.jobId]?.errorCode ? MAGIC_ERROR_TEXT[jobs[c.jobId]!.errorCode!] : 'the moving picture could not be made.'}
                    </span>{' '}
                    <button className="c-btn" disabled={busy} onClick={() => void retry(c.jobId)}>
                      Try again{budget ? ` (about ${money(budget.prices[String(c.seconds)] ?? 0)})` : ''}
                    </button>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <label className="c-field">
        <span>The idea for this page</span>
        <input
          value={record.idea}
          maxLength={200}
          onChange={(e) => setRecord({ ...record, idea: e.target.value })}
          onBlur={() => saveMagicPage(pageId, record)}
        />
      </label>
      <button className="c-btn" disabled={busy || !record.idea.trim()} onClick={() => void rewriteAll()}>
        ✨ Rewrite all the words
      </button>
      {note ? <p className="c-note" role="status">{note}</p> : null}
    </section>
  );
}

/** "✨ Rewrite" beside one text field of a page that was made from an idea. */
export function RewriteButton({
  pageId,
  layout,
  slot,
  text,
  onText,
}: {
  pageId: string;
  layout: LayoutDef;
  slot: TextSlot;
  /** The page's words as they are now, so the new ones fit with the rest. */
  text: Record<string, string>;
  onText: (value: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const record = loadMagicPage(pageId);
  if (!record) return null;
  const go = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const w = await writeMagicWords({ idea: record.idea, layoutName: layout.name, slots: [toSlot(slot)], current: text });
      const next = fit([slot], w.text)[slot.id];
      if (next) onText(next);
    } catch (e) {
      setProblem(errorOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="c-btn m-rewrite" disabled={busy} onClick={() => void go()}>
        {busy ? 'Writing…' : '✨ Rewrite'}
      </button>
      {problem ? <small className="c-error">{problem}</small> : null}
    </>
  );
}
