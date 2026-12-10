import type { LayoutDef, PaperState } from '@dp/paper';
import { useEffect, useRef, useState } from 'react';
import { deleteVideo, getLibrary, uploadVideo, type LibraryVideo } from './api';

interface Props {
  layout: LayoutDef;
  state: PaperState;
  library: LibraryVideo[];
  onLibrary: (library: LibraryVideo[]) => void;
  onPick: (frameId: string, videoId: string | undefined) => void;
}

/** Frame-by-frame video choice, plus adding and deleting Mom's own videos. */
export function VideoPicker({ layout, state, library, onLibrary, onPick }: Props) {
  const [progress, setProgress] = useState<{ name: string; fraction: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const busy = library.some((v) => v.status === 'processing');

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
        await uploadVideo(file, (fraction) => setProgress({ name: file.name, fraction }));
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
      for (const [layoutId, picks] of Object.entries(state.frameVideos)) {
        for (const [frame, id] of Object.entries(picks)) if (id === video.id && layoutId === layout.id) onPick(frame, undefined);
      }
      onLibrary(await getLibrary());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete that video');
    }
  };

  return (
    <section className="c-section">
      <h2>Videos</h2>
      {layout.frames.map((f) => (
        <div key={f.id} className="c-frame">
          <strong>{f.label}</strong>
          {f.hint ? <small>{f.hint}</small> : null}
          <div className="c-strip">
            {library.map((v) => (
              <div key={v.id} className="c-clip">
                <button
                  className={state.frameVideos[layout.id]?.[f.id] === v.id ? 'is-on' : ''}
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
        </div>
      ))}

      {library.filter((v) => v.status === 'failed').map((v) => (
        <p key={v.id} className="c-error">
          "{v.name}": {v.error ?? 'could not be prepared'}
        </p>
      ))}

      <label className="c-add">
        <input ref={fileInput} type="file" accept="video/*" multiple hidden onChange={(e) => void add(e.target.files)} />
        {progress ? `Sending ${progress.name}… ${Math.round(progress.fraction * 100)}%` : '＋ Add your own video'}
      </label>
      {progress ? <progress className="c-progress" value={progress.fraction} max={1} /> : null}
      {error ? <p className="c-error">{error}</p> : null}
    </section>
  );
}
