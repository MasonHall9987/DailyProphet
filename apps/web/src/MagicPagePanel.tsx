import type { FrameSlot, FrameStill, LayoutDef, SavedPage, TextSlot } from '@dp/paper';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MAGIC_ERROR_TEXT,
  MagicError,
  getLibrary,
  getMagicBudget,
  getMagicJobs,
  writeMagicWords,
  type LibraryVideo,
  type MagicBudget,
  type MagicJob,
  type MagicSlot,
} from './api';
import { loadMagicPage, saveMagicPage, type MagicPageRecord, type PendingClip } from './magicPending';
import { MagicSceneSheet } from './magicScene';

const toSlot = (s: TextSlot): MagicSlot => ({ id: s.id, label: s.label, maxLength: s.maxLength, multiline: !!s.multiline, example: s.default });
const fit = (slots: TextSlot[], text: Record<string, string>) =>
  Object.fromEntries(slots.filter((s) => text[s.id]).map((s) => [s.id, text[s.id]!.slice(0, s.maxLength)]));

const errorOf = (e: unknown) => (e instanceof MagicError ? e.message : MAGIC_ERROR_TEXT.failed);
const photoUrl = (photoId: string) => `/api/magic/photos/${encodeURIComponent(photoId)}`;
/** What the words are about when the page wasn't made from an idea. */
const ideaFor = (record: MagicPageRecord | null, layout: LayoutDef, text: Record<string, string>) =>
  record?.idea.trim() || `The page as it is now: ${layout.textSlots.map((s) => text[s.id] ?? '').filter(Boolean).join(' / ')}`.slice(0, 600);

/** settled: its loop is in the saved page, so there is nothing to report (it can still be remade). */
type ClipStatus = 'making' | 'preparing' | 'ready' | 'elsewhere' | 'failed' | 'settled';

interface PanelProps {
  pageId: string;
  layout: LayoutDef;
  draft: SavedPage;
  saved: SavedPage | undefined;
  /** The page's words as shown (each slot falling back to the template's). */
  text: Record<string, string>;
  onLibrary: (library: LibraryVideo[]) => void;
  /** Put a finished loop in a frame. */
  onFill: (frameId: string, videoId: string, replaces: string | undefined) => void;
  /** Replace some of the page's words. */
  onWords: (text: Record<string, string>) => void;
  /** Frames to show as a still with a waving wand while their loop is being made. */
  onStills: (stills: Record<string, FrameStill>) => void;
  /** The frame whose scene is being (re)made, if any; opened here or from the video picker. */
  sheet: FrameSlot | null;
  onSheet: (frame: FrameSlot | null) => void;
}

/**
 * The magic part of the page editor, when the tablet has its keys: a "Change the words" box, how each
 * loop is coming along (each drops into its frame when ready), and remaking any scene.
 * Renders nothing when moving pictures aren't switched on.
 */
export function MagicPagePanel({ pageId, layout, draft, saved, text, onLibrary, onFill, onWords, onStills, sheet, onSheet }: PanelProps) {
  const [record, setRecord] = useState<MagicPageRecord | null>(() => loadMagicPage(pageId));
  const [jobs, setJobs] = useState<Record<string, MagicJob> | null>(null);
  const [budget, setBudget] = useState<MagicBudget | null>(null);
  const [change, setChange] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef({ draft, onFill, onLibrary });
  latest.current = { draft, onFill, onLibrary };

  const keep = useCallback(
    (next: MagicPageRecord) => {
      setRecord(next);
      saveMagicPage(pageId, next);
    },
    [pageId],
  );

  useEffect(() => {
    getMagicBudget().then(setBudget, () => undefined);
  }, []);

  const clips = record?.clips ?? [];
  const clipsRef = useRef(clips);
  clipsRef.current = clips;

  // Remember each finished loop with its scene, so it is known after the tablet forgets the job.
  useEffect(() => {
    if (!record || !jobs) return;
    if (!record.clips.some((c) => !c.videoId && jobs[c.jobId]?.videoId)) return;
    keep({ ...record, clips: record.clips.map((c) => (c.videoId || !jobs[c.jobId]?.videoId ? c : { ...c, videoId: jobs[c.jobId]!.videoId })) });
  }, [record, jobs, keep]);

  const statusOf = (c: PendingClip): ClipStatus => {
    const job = jobs?.[c.jobId];
    const videoId = c.videoId ?? job?.videoId;
    if (videoId) {
      const now = draft.frames[c.frameId];
      if (saved?.frames[c.frameId] === videoId) return 'settled';
      if (now === videoId) return 'ready';
      // Made, and on its way into its frame (once the tablet has it ready) unless she has picked another since.
      return !now || now === c.replaces ? 'preparing' : 'elsewhere';
    }
    if ((jobs && !job) || job?.status === 'failed') return 'failed';
    return job?.status === 'done' ? 'preparing' : 'making';
  };

  // Keep asking the tablet while any loop is on its way; restart only when that set changes.
  const waitingKey = clips.filter((c) => ['making', 'preparing'].includes(statusOf(c))).map((c) => c.jobId).join();

  useEffect(() => {
    if (!waitingKey) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const list = await getMagicJobs();
        if (stopped) return;
        setJobs(Object.fromEntries(list.map((j) => [j.id, j])));
        const made = (c: PendingClip) => c.videoId ?? list.find((j) => j.id === c.jobId)?.videoId;
        if (clipsRef.current.some(made)) {
          const library = await getLibrary();
          if (stopped) return;
          latest.current.onLibrary(library);
          for (const c of clipsRef.current) {
            const videoId = made(c);
            const video = videoId ? library.find((v) => v.id === videoId) : undefined;
            const now = latest.current.draft.frames[c.frameId];
            // Into an empty frame, or in place of the loop being remade; never over one she picked since.
            if (video?.status === 'ready' && now !== video.id && (!now || now === c.replaces)) latest.current.onFill(c.frameId, video.id, c.replaces);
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
  }, [waitingKey]);

  // The wand, over each frame whose loop is still on its way.
  const stillsKey = JSON.stringify(clips.map((c) => [c.frameId, c.photoId, statusOf(c)]));
  const stillsRef = useRef(onStills);
  stillsRef.current = onStills;
  useEffect(() => {
    const stills: Record<string, FrameStill> = {};
    for (const [frameId, photoId, status] of JSON.parse(stillsKey) as Array<[string, string, ClipStatus]>) {
      if (status === 'making' || status === 'preparing') stills[frameId] = { src: photoUrl(photoId), making: true };
    }
    stillsRef.current(stills);
  }, [stillsKey]);

  if (!budget?.available) return null;

  const changeWords = async () => {
    setBusy(true);
    setNote(null);
    try {
      const w = await writeMagicWords({
        idea: ideaFor(record, layout, text),
        layoutName: layout.name,
        slots: layout.textSlots.map(toSlot),
        current: text,
        change: change.trim(),
      });
      onWords(fit(layout.textSlots, w.text));
      setBudget(w.budget);
      setChange('');
      setNote('Words changed ✓ (Save to keep them)');
    } catch (e) {
      setNote(errorOf(e));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = (jobId: string) => record && keep({ ...record, clips: record.clips.filter((c) => c.jobId !== jobId) });
  const sheetClip = sheet ? clips.find((c) => c.frameId === sheet.id) : undefined;
  const frameLabel = (frameId: string) => layout.frames.find((f) => f.id === frameId)?.label ?? frameId;

  return (
    <section className="m-panel">
      <label className="c-field">
        <span>✨ Change the words</span>
        <textarea
          rows={2}
          maxLength={300}
          placeholder="e.g. Make it funnier and mention Grandpa's birthday"
          value={change}
          onChange={(e) => setChange(e.target.value)}
        />
      </label>
      <button className="c-btn" disabled={busy || !change.trim()} onClick={() => void changeWords()}>
        {busy ? 'Changing the words…' : '✨ Change the words'}
      </button>
      {note ? (
        <p className="c-note" role="status">
          {note}
        </p>
      ) : null}

      {clips.length > 0 ? (
        <ul className="m-clips">
          {clips.map((c) => {
            const st = statusOf(c);
            const frame = layout.frames.find((f) => f.id === c.frameId);
            return (
              <li key={c.jobId}>
                <strong>{frameLabel(c.frameId)}:</strong>{' '}
                {st === 'making' ? '🪄 making your moving picture… about 2 minutes. It drops in by itself.' : null}
                {st === 'preparing' ? 'almost ready…' : null}
                {st === 'ready' ? 'moving picture ready ✓ (Save to keep it)' : null}
                {st === 'elsewhere' ? (
                  <>
                    ready, and saved in your videos.{' '}
                    <button className="c-btn" onClick={() => onFill(c.frameId, (c.videoId ?? jobs?.[c.jobId]?.videoId)!, draft.frames[c.frameId])}>
                      Use it here
                    </button>
                  </>
                ) : null}
                {st === 'failed' ? (
                  <span className="c-error">
                    {jobs?.[c.jobId]?.errorCode ? MAGIC_ERROR_TEXT[jobs[c.jobId]!.errorCode!] : 'the moving picture could not be made.'}
                  </span>
                ) : null}{' '}
                {st === 'settled' ? 'moving picture ✓ ' : null}
                {st !== 'making' && st !== 'preparing' && frame ? (
                  <button className="c-btn" onClick={() => onSheet(frame)}>
                    {st === 'failed' ? 'Try again…' : '🪄 Remake this scene'}
                  </button>
                ) : null}
                {st === 'failed' || st === 'elsewhere' ? (
                  <button className="c-btn" aria-label={`Dismiss ${frameLabel(c.frameId)}`} onClick={() => dismiss(c.jobId)}>
                    ×
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {sheet ? (
        <MagicSceneSheet
          layout={layout}
          frame={sheet}
          from={
            sheetClip
              ? { photoId: sheetClip.photoId, wish: sheetClip.wish ?? '', seconds: sheetClip.seconds, ...(sheetClip.prompt ? { prompt: sheetClip.prompt } : {}) }
              : undefined
          }
          budget={budget}
          onBudget={setBudget}
          onClose={() => onSheet(null)}
          onStarted={(s) => {
            const clip: PendingClip = {
              jobId: s.jobId,
              frameId: sheet.id,
              frameLabel: sheet.label,
              photoId: s.photoId,
              seconds: s.seconds,
              wish: s.wish,
              prompt: s.prompt,
              replaces: draft.frames[sheet.id],
            };
            const base = record ?? { idea: '', layoutName: layout.name, clips: [] };
            keep({ ...base, clips: [...base.clips.filter((c) => c.frameId !== sheet.id), clip] });
            // Known to be on its way before the next look at the tablet's list.
            const job: MagicJob = { id: s.jobId, photoId: s.photoId, wish: s.wish, seconds: s.seconds, status: 'making', createdAt: Date.now() };
            setJobs((all) => (all ? { ...all, [s.jobId]: job } : all));
            onSheet(null);
          }}
        />
      ) : null}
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
  if (!record?.idea.trim()) return null;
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
