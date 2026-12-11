import type { FrameSlot, LayoutDef } from '@dp/paper';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MAGIC_ERROR_TEXT,
  MagicError,
  getLibrary,
  getMagicBudget,
  getMagicIdeas,
  getMagicJobs,
  startMagicVideo,
  uploadMagicPhoto,
  type LibraryVideo,
  type MagicBudget,
  type MagicErrorCode,
} from './api';

type Step = 'picture' | 'idea' | 'length' | 'making' | 'result';

interface Props {
  layout: LayoutDef;
  frame: FrameSlot;
  budget: MagicBudget;
  onBudget: (budget: MagicBudget) => void;
  onLibrary: (library: LibraryVideo[]) => void;
  /** Mom pressed "Use it": put this library video in the frame. */
  onUse: (videoId: string) => void;
  onClose: () => void;
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** The video models make roughly 16:9 down to 9:16; a frame wider or taller than that crops the rest itself. */
const modelAspect = (frame: FrameSlot) => clamp(frame.aspect ?? 4 / 3, 9 / 16, 16 / 9);

// ---- cropping (what she sees in the preview is exactly what is sent) ----

interface Crop {
  zoom: number;
  /** Centre of the crop, in picture pixels. */
  cx: number;
  cy: number;
}

function cropRect(img: { width: number; height: number }, aspect: number, crop: Crop) {
  let cw: number;
  let ch: number;
  if (img.width / img.height > aspect) {
    ch = img.height;
    cw = ch * aspect;
  } else {
    cw = img.width;
    ch = cw / aspect;
  }
  cw /= crop.zoom;
  ch /= crop.zoom;
  return { x: clamp(crop.cx - cw / 2, 0, img.width - cw), y: clamp(crop.cy - ch / 2, 0, img.height - ch), cw, ch };
}

function draw(canvas: HTMLCanvasElement, img: ImageBitmap, aspect: number, crop: Crop, width: number) {
  canvas.width = width;
  canvas.height = Math.round(width / aspect);
  const r = cropRect(img, aspect, crop);
  canvas.getContext('2d')!.drawImage(img, r.x, r.y, r.cw, r.ch, 0, 0, canvas.width, canvas.height);
}

function exportCrop(img: ImageBitmap, aspect: number, crop: Crop): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const long = 1280;
  draw(canvas, img, aspect, crop, aspect >= 1 ? long : Math.round(long * aspect));
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('crop'))), 'image/jpeg', 0.92));
}

function CropPreview({ img, aspect, crop, onCrop }: { img: ImageBitmap; aspect: number; crop: Crop; onCrop: (c: Crop) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; crop: Crop } | null>(null);
  useEffect(() => {
    if (canvas.current) draw(canvas.current, img, aspect, crop, 720);
  }, [img, aspect, crop]);

  return (
    <div>
      <canvas
        ref={canvas}
        className="m-crop"
        style={{ aspectRatio: String(aspect), width: `min(100%, ${(55 * aspect).toFixed(1)}vh)` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, crop };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const r = cropRect(img, aspect, d.crop);
          const scale = r.cw / e.currentTarget.clientWidth;
          onCrop({ ...d.crop, cx: d.crop.cx - (e.clientX - d.x) * scale, cy: d.crop.cy - (e.clientY - d.y) * scale });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      />
      <label className="m-zoom">
        <span>Zoom</span>
        <input type="range" min={1} max={3} step={0.05} value={crop.zoom} onChange={(e) => onCrop({ ...crop, zoom: Number(e.target.value) })} />
      </label>
    </div>
  );
}

// ---- the wizard ----

export function MagicWizard({ layout, frame, budget, onBudget, onLibrary, onUse, onClose }: Props) {
  const aspect = modelAspect(frame);
  const [step, setStep] = useState<Step>('picture');
  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, cx: 0, cy: 0 });
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<string[] | 'loading' | 'none'>('loading');
  const [wish, setWish] = useState('');
  const [ownWords, setOwnWords] = useState(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [video, setVideo] = useState<LibraryVideo | null>(null);
  const [error, setError] = useState<MagicErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const price = (s: number) => budget.prices[String(s)] ?? 0;
  const lengths = Object.keys(budget.prices).map(Number).sort((a, b) => a - b);

  const fail = (e: unknown) => setError(e instanceof MagicError ? e.code : 'failed');

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const bitmap = await createImageBitmap(file);
      setImg(bitmap);
      setCrop({ zoom: 1, cx: bitmap.width / 2, cy: bitmap.height / 2 });
      setPhotoId(null); // a different picture needs sending (and looking at) again
    } catch {
      setError('bad-photo');
    }
  };

  const loadIdeas = useCallback(async (id: string) => {
    setIdeas('loading');
    try {
      setIdeas(await getMagicIdeas(id));
    } catch (e) {
      // The ideas are a nicety: she can always describe it herself.
      setIdeas('none');
      if (e instanceof MagicError && e.code !== 'failed') setError(e.code);
    }
  }, []);

  const toIdea = async () => {
    if (!img) return;
    setBusy(true);
    setError(null);
    try {
      // Sent once per picture/crop; Back and Next again keep the same one if nothing changed.
      const sent = await uploadMagicPhoto(await exportCrop(img, aspect, crop), aspect);
      setPhotoId(sent.photoId);
      setStep('idea');
      void loadIdeas(sent.photoId);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const toLength = async () => {
    setError(null);
    setStep('length');
    try {
      onBudget(await getMagicBudget());
    } catch {
      /* the numbers on screen are good enough */
    }
  };

  const make = async (secs: number) => {
    if (!photoId || !wish.trim()) return;
    setBusy(true);
    setError(null);
    setSeconds(secs);
    try {
      const started = await startMagicVideo({ photoId, wish: wish.trim(), seconds: secs, templates: [layout.id] });
      onBudget(started.budget);
      setJobId(started.jobId);
      setVideo(null);
      setStep('making');
    } catch (e) {
      fail(e);
      if (e instanceof MagicError && e.code === 'over-budget') void getMagicBudget().then(onBudget, () => undefined);
    } finally {
      setBusy(false);
    }
  };

  // While the tablet is making it, keep asking. It carries on if this page is closed.
  useEffect(() => {
    if (step !== 'making' || !jobId) return;
    let stopped = false;
    const tick = async () => {
      try {
        const job = (await getMagicJobs()).find((j) => j.id === jobId);
        if (stopped) return;
        if (!job || job.status === 'failed') {
          setError(job?.errorCode ?? 'failed');
          void getMagicBudget().then(onBudget, () => undefined); // a failed job is refunded
          return;
        }
        const library = await getLibrary();
        if (stopped) return;
        onLibrary(library);
        if (job.status === 'done') {
          const v = library.find((x) => x.id === job.videoId);
          if (v?.status === 'ready') {
            setVideo(v);
            setStep('result');
            return;
          }
          if (v?.status === 'failed') {
            setError('failed');
            return;
          }
        }
      } catch {
        /* the tablet is busy for a moment; ask again */
      }
      if (!stopped) timer = setTimeout(() => void tick(), 2500);
    };
    let timer = setTimeout(() => void tick(), 2500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [step, jobId, onBudget, onLibrary]);

  const back: Partial<Record<Step, Step>> = { idea: 'picture', length: 'idea' };
  const errorBox = error ? (
    <p className="c-error" role="alert">
      {MAGIC_ERROR_TEXT[error]}
    </p>
  ) : null;

  return (
    <div className="m-overlay" role="dialog" aria-label="Make a moving photo">
      <div className="m-wrap">
        <div className="m-top">
          {back[step] ? (
            <button className="c-btn" onClick={() => { setError(null); setStep(back[step]!); }}>← Back</button>
          ) : (
            <span />
          )}
          <button className="c-btn" onClick={onClose}>{step === 'making' && !error ? 'Close (it keeps going)' : 'Close'}</button>
        </div>

        {step === 'picture' ? (
          <>
            <h2 className="m-h">Your picture</h2>
            <p className="m-p">Choose the picture you made. Drag it to line it up in the {frame.label.toLowerCase()} frame.</p>
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => void choose(e.target.files?.[0])} />
            {img ? <CropPreview img={img} aspect={aspect} crop={crop} onCrop={setCrop} /> : null}
            {errorBox}
            <button className={`c-btn m-big${img ? '' : ' is-primary'}`} onClick={() => fileInput.current?.click()}>
              {img ? 'Choose a different picture' : 'Choose a picture'}
            </button>
            {img ? (
              <button className="c-btn is-primary m-big" disabled={busy} onClick={() => void toIdea()}>
                {busy ? 'Sending…' : 'Next'}
              </button>
            ) : null}
          </>
        ) : null}

        {step === 'idea' ? (
          <>
            <h2 className="m-h">What should happen?</h2>
            {ideas === 'loading' ? <p className="m-p">Looking at your picture…</p> : null}
            {Array.isArray(ideas) ? (
              <>
                <p className="m-p">Pick an idea, or write your own.</p>
                {ideas.map((idea) => (
                  <button
                    key={idea}
                    className={`c-btn m-big m-idea${!ownWords && wish === idea ? ' is-on' : ''}`}
                    onClick={() => { setOwnWords(false); setWish(idea); setError(null); }}
                  >
                    {idea}
                  </button>
                ))}
              </>
            ) : null}
            {ideas === 'none' ? <p className="m-p">No ideas this time, but you can describe it yourself.</p> : null}
            {ideas !== 'loading' ? (
              <>
                <button className={`c-btn m-big m-idea${ownWords ? ' is-on' : ''}`} onClick={() => { setOwnWords(true); setWish(''); }}>
                  Or describe it yourself…
                </button>
                {ownWords ? (
                  <textarea
                    className="m-text"
                    autoFocus
                    rows={3}
                    maxLength={300}
                    placeholder="e.g. The cat slowly closes its eyes and opens them again"
                    value={wish}
                    onChange={(e) => setWish(e.target.value)}
                  />
                ) : null}
              </>
            ) : null}
            {errorBox}
            <button className="c-btn is-primary m-big" disabled={!wish.trim() || ideas === 'loading'} onClick={() => void toLength()}>
              Next
            </button>
          </>
        ) : null}

        {step === 'length' ? (
          <>
            <h2 className="m-h">How long?</h2>
            <p className="m-p">
              You have <strong>{money(budget.leftCents)}</strong> left this month.
            </p>
            {lengths.map((s) => (
              <button key={s} className="c-btn is-primary m-big" disabled={busy || price(s) > budget.leftCents} onClick={() => void make(s)}>
                {s} seconds · about {money(price(s))}
              </button>
            ))}
            {lengths.every((s) => price(s) > budget.leftCents) ? (
              <p className="c-error">{MAGIC_ERROR_TEXT['over-budget']}</p>
            ) : (
              <p className="c-note">The price is taken off this month&rsquo;s allowance when it starts, and put back if it fails.</p>
            )}
            {errorBox}
          </>
        ) : null}

        {step === 'making' ? (
          <>
            <h2 className="m-h">{error ? "That didn't work" : 'Making it…'}</h2>
            {error ? (
              <>
                {errorBox}
                <button className="c-btn is-primary m-big" disabled={busy || !seconds || price(seconds) > budget.leftCents} onClick={() => void make(seconds!)}>
                  Try again{seconds ? ` (about ${money(price(seconds))})` : ''}
                </button>
                <button className="c-btn m-big" onClick={() => { setError(null); setStep('idea'); }}>Change the idea</button>
              </>
            ) : (
              <>
                <div className="m-owls" aria-hidden>🦉</div>
                <p className="m-p">The owls are on it. This takes about 2 minutes.</p>
                <p className="c-note">You can close this page. It keeps going on the tablet, and the finished picture will be waiting in your videos.</p>
              </>
            )}
          </>
        ) : null}

        {step === 'result' && video ? (
          <>
            <h2 className="m-h">Here it is!</h2>
            <div className="m-result" style={{ aspectRatio: String(aspect) }}>
              <video src={video.url} loop muted autoPlay playsInline />
            </div>
            <button className="c-btn is-primary m-big" onClick={() => onUse(video.id)}>Use it</button>
            <button className="c-btn m-big" disabled={busy || !seconds || price(seconds) > budget.leftCents} onClick={() => void make(seconds!)}>
              Try again{seconds ? ` (about ${money(price(seconds))} more)` : ''}
            </button>
            <button className="c-btn m-big" onClick={() => { setError(null); setStep('idea'); }}>Change the idea</button>
            <p className="c-note">It&rsquo;s saved in your videos either way. Trying again makes a new one and costs again.</p>
            {errorBox}
          </>
        ) : null}
      </div>
    </div>
  );
}
