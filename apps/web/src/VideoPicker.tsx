import { LAYOUTS, type FrameSlot, type LayoutDef } from '@dp/paper';
import { useEffect, useRef, useState } from 'react';
import { deleteVideo, getLibrary, getMagicBudget, patchVideo, uploadVideo, videoFits, type LibraryVideo, type MagicBudget } from './api';
import { MagicWizard } from './MagicWizard';

interface Props {
  layout: LayoutDef;
  /** frameId -> videoId for the page being edited. */
  picks: Record<string, string>;
  library: LibraryVideo[];
  onLibrary: (library: LibraryVideo[]) => void;
  onPick: (frameId: string, videoId: string | undefined) => void;
  /** Called after an upload has been deleted from the tablet. */
  onDeleted: (videoId: string) => void;
}

const layoutName = (id: string) => LAYOUTS.find((l) => l.id === id)?.name;

/** "Front Page, Wanted Poster", or "Every template" for an untagged video. */
function tagSummary(video: LibraryVideo): string {
  const names = video.templates.map(layoutName).filter((n): n is string => !!n);
  return names.length > 0 ? names.join(', ') : 'Every template';
}

/**
 * Frame-by-frame video choice for one page: this template's videos (and untagged ones) with a
 * "Show all videos" switch, plus adding, tagging and deleting Mom's own videos.
 */
export function VideoPicker({ layout, picks, library, onLibrary, onPick, onDeleted }: Props) {
  const [progress, setProgress] = useState<{ name: string; fraction: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [tagging, setTagging] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // "Make a moving photo" only appears when the tablet has its keys; null until we know.
  const [magic, setMagic] = useState<MagicBudget | null>(null);
  const [wizardFrame, setWizardFrame] = useState<FrameSlot | null>(null);
  useEffect(() => {
    getMagicBudget().then((b) => setMagic(b.available ? b : null), () => setMagic(null));
  }, []);
  const busy = library.some((v) => v.status === 'processing');
  const picked = new Set(Object.values(picks));
  // Videos picked for this page stay visible even if their tags would hide them.
  const visible = library.filter((v) => showAll || videoFits(v, layout.id) || picked.has(v.id));
  const hiddenCount = library.length - visible.length;
  const uploads = library.filter((v) => !v.preset);

  // While the tablet is preparing a video, keep checking until it's ready.
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void getLibrary().then(onLibrary), 1500);
    return () => clearInterval(t);
  }, [busy, onLibrary]);

  const add = async (files: FileList | null) => {
    if (!files) return;
    setError(null);
    for (const file of Array.from(files)) {
      try {
        setProgress({ name: file.name, fraction: 0 });
        // A video added while editing a template is tagged for it.
        await uploadVideo(file, [layout.id], (fraction) => setProgress({ name: file.name, fraction }));
        onLibrary(await getLibrary());
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Upload failed');
        break;
      }
    }
    setProgress(null);
    if (fileInput.current) fileInput.current.value = '';
  };

  const remove = async (video: LibraryVideo) => {
    if (!window.confirm(`Delete "${video.name}" from the tablet?`)) return;
    try {
      await deleteVideo(video.id);
      onDeleted(video.id);
      onLibrary(await getLibrary());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete that video');
    }
  };

  const retag = async (video: LibraryVideo, template: string, on: boolean) => {
    const templates = on ? [...video.templates, template] : video.templates.filter((t) => t !== template);
    // Optimistic, so the checkbox answers at once; the refetch below makes it the truth.
    onLibrary(library.map((v) => (v.id === video.id ? { ...v, templates } : v)));
    try {
      await patchVideo(video.id, { templates });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change that video');
    }
    onLibrary(await getLibrary());
  };

  return (
    <section className="c-section">
      <h2>Videos</h2>
      <label className="c-check">
        <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
        <span>Show all videos{!showAll && hiddenCount > 0 ? ` (${hiddenCount} more for other templates)` : ''}</span>
      </label>

      {layout.frames.map((f) => (
        <div key={f.id} className="c-frame">
          <strong>{f.label}</strong>
          {f.hint ? <small>{f.hint}</small> : null}
          <div className="c-strip">
            {visible.length === 0 ? <p className="c-note">No videos for {layout.name} yet. Add your own below.</p> : null}
            {visible.map((v) => (
              <div key={v.id} className="c-clip">
                <button
                  className={picks[f.id] === v.id ? 'is-on' : ''}
                  disabled={v.status !== 'ready'}
                  onClick={() => onPick(f.id, v.id)}
                >
                  {v.status === 'ready' && v.thumb ? (
                    <img src={v.thumb} alt="" />
                  ) : v.status === 'ready' ? (
                    <video src={v.url} muted playsInline preload="metadata" />
                  ) : (
                    <div className="c-clip-wait">{v.status === 'processing' ? 'Preparing…' : 'Failed'}</div>
                  )}
                  <span>{v.name}</span>
                </button>
                {!v.preset ? (
                  <button className="c-clip-del" aria-label={`Delete ${v.name}`} onClick={() => void remove(v)}>
                    ×
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          {magic ? (
            <button className="c-btn c-magic" onClick={() => setWizardFrame(f)}>
              ✨ Make a moving photo
            </button>
          ) : null}
        </div>
      ))}

      {magic && wizardFrame ? (
        <MagicWizard
          layout={layout}
          frame={wizardFrame}
          budget={magic}
          onBudget={(b) => setMagic(b.available ? b : null)}
          onLibrary={onLibrary}
          onUse={(videoId) => {
            onPick(wizardFrame.id, videoId);
            setWizardFrame(null);
          }}
          onClose={() => setWizardFrame(null)}
        />
      ) : null}

      {library.filter((v) => v.status === 'failed').map((v) => (
        <p key={v.id} className="c-error">
          "{v.name}": {v.error ?? 'could not be prepared'}
        </p>
      ))}

      <label className="c-add">
        <input ref={fileInput} type="file" accept="video/*" multiple hidden onChange={(e) => void add(e.target.files)} />
        {progress ? `Sending ${progress.name}… ${Math.round(progress.fraction * 100)}%` : `＋ Add your own video for ${layout.name}`}
      </label>
      {progress ? <progress className="c-progress" value={progress.fraction} max={1} /> : null}
      {error ? <p className="c-error">{error}</p> : null}

      {uploads.length > 0 ? (
        <div className="c-mine">
          <h3>Your videos</h3>
          <ul>
            {uploads.map((v) => (
              <li key={v.id}>
                <div className="c-mine-row">
                  <span className="c-mine-name">
                    <strong>{v.name}</strong>
                    <small>{tagSummary(v)}</small>
                  </span>
                  <button className="c-btn" onClick={() => setTagging(tagging === v.id ? null : v.id)}>
                    Templates…
                  </button>
                </div>
                {tagging === v.id ? (
                  <div className="c-tags">
                    {LAYOUTS.map((l) => (
                      <label key={l.id} className="c-check">
                        <input type="checkbox" checked={v.templates.includes(l.id)} onChange={(e) => void retag(v, l.id, e.target.checked)} />
                        <span>{l.name}</span>
                      </label>
                    ))}
                    <p className="c-note">Tick none and this video shows in every template.</p>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
