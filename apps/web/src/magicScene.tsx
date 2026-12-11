import type { FrameSlot, LayoutDef } from '@dp/paper';
import { useEffect, useRef, useState } from 'react';
import {
  MAGIC_ERROR_TEXT,
  MagicError,
  getMagicBudget,
  getMagicIdeas,
  startMagicVideos,
  uploadMagicPhoto,
  writeMagicScene,
  type MagicBudget,
  type MagicErrorCode,
} from './api';
import { CropPreview, exportCrop, modelAspect, money, type Crop } from './magicCommon';

/**
 * One moving picture in the making: the picture Mom chose and how it's cropped, what she wants to
 * happen in it, how long it should be, and the video prompt Claude wrote for her to approve.
 * Shared by "Make a new page" and "Remake this scene", so both work the same way.
 */
export interface Scene {
  img: ImageBitmap | null;
  /** Changes when she chooses another picture (not when she re-crops), so ideas are fetched once per picture. */
  pictureId: number;
  crop: Crop;
  /** Bumped on every picture or crop change; the still and the copy on the tablet follow it. */
  rev: number;
  /** The cropped picture, for showing it in its frame. */
  stillUrl?: string | undefined;
  stillRev?: number | undefined;
  /** The cropped picture on the tablet. */
  photoId?: string | undefined;
  sentRev?: number | undefined;
  wish: string;
  seconds: number;
  /** Claude's video prompt, written for `promptFor` (the picture and wish at the time). */
  prompt?: string | undefined;
  promptFor?: string | undefined;
  ideas?: string[] | 'loading' | 'none' | undefined;
  ideasFor?: number | undefined;
}

export const DEFAULT_SECONDS = 5;
let nextPicture = 1;
const errorCode = (e: unknown): MagicErrorCode => (e instanceof MagicError ? e.code : 'failed');

export const emptyScene = (seconds = DEFAULT_SECONDS): Scene => ({ img: null, pictureId: 0, crop: { zoom: 1, cx: 0, cy: 0 }, rev: 0, wish: '', seconds });
/** The current crop is on the tablet. */
export const sceneSent = (s: Scene) => !!s.img && !!s.photoId && s.sentRev === s.rev;
export const promptKey = (s: Scene) => `${s.photoId ?? ''}|${s.wish.trim()}`;
/** Claude's prompt matches the picture and wish as they are now. */
export const promptFresh = (s: Scene) => !!s.prompt && sceneSent(s) && s.promptFor === promptKey(s);
export const scenePrice = (budget: MagicBudget, s: Scene) => budget.prices[String(s.seconds)] ?? 0;
export const sceneLengths = (budget: MagicBudget) => Object.keys(budget.prices).map(Number).sort((a, b) => a - b);

/** A scene from a picture already on the tablet (for remaking it): that picture is already cropped to its frame. */
export async function sceneFromPhoto(photoId: string, wish: string, seconds: number, prompt?: string): Promise<Scene> {
  const res = await fetch(`/api/magic/photos/${encodeURIComponent(photoId)}`);
  if (!res.ok) throw new MagicError('bad-photo');
  const img = await createImageBitmap(await res.blob());
  const scene: Scene = {
    img,
    pictureId: nextPicture++,
    crop: { zoom: 1, cx: img.width / 2, cy: img.height / 2 },
    rev: 1,
    stillUrl: `/api/magic/photos/${encodeURIComponent(photoId)}`,
    stillRev: 1,
    photoId,
    sentRev: 1,
    wish,
    seconds,
  };
  return prompt ? { ...scene, prompt, promptFor: promptKey(scene), ideas: 'none', ideasFor: scene.pictureId } : scene;
}

type SceneChange = (change: (s: Scene) => Scene) => void;

/**
 * Picture, crop, "what should happen" and how long, for one frame. Once the crop rests, the cropped
 * picture is made into a still (for the page preview) and sent to the tablet, and three ideas for
 * what could move are fetched for each new picture.
 */
export function SceneForm({
  frame,
  scene,
  onScene,
  budget,
  onError,
}: {
  frame: FrameSlot;
  scene: Scene;
  onScene: SceneChange;
  budget: MagicBudget;
  onError: (code: MagicErrorCode) => void;
}) {
  const aspect = modelAspect(frame);
  const cb = useRef({ onScene, onError });
  cb.current = { onScene, onError };

  useEffect(() => {
    const { img, crop, rev } = scene;
    if (!img || (scene.stillRev === rev && scene.sentRev === rev)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const blob = await exportCrop(img, aspect, crop);
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          cb.current.onScene((s) => (s.rev === rev ? { ...s, stillUrl: url, stillRev: rev } : s));
          const sent = await uploadMagicPhoto(blob, aspect);
          cb.current.onScene((s) => (s.rev === rev ? { ...s, photoId: sent.photoId, sentRev: rev } : s));
        } catch (e) {
          if (!cancelled) cb.current.onError(e instanceof MagicError ? e.code : 'bad-photo');
        }
      })();
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  // Only a new picture or crop starts this; the still and upload landing must not restart it.
  }, [scene.img, scene.crop, scene.rev, aspect]);

  useEffect(() => {
    const { photoId, pictureId } = scene;
    if (!photoId || scene.ideasFor === pictureId) return;
    cb.current.onScene((s) => ({ ...s, ideas: 'loading', ideasFor: pictureId }));
    getMagicIdeas([photoId], 'motion').then(
      (ideas) => cb.current.onScene((s) => (s.ideasFor === pictureId ? { ...s, ideas } : s)),
      // The ideas are a nicety: she can always describe it herself.
      () => cb.current.onScene((s) => (s.ideasFor === pictureId ? { ...s, ideas: 'none' } : s)),
    );
  }, [scene.photoId, scene.pictureId, scene.ideasFor]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      const img = await createImageBitmap(file);
      const pictureId = nextPicture++;
      onScene((s) => ({
        ...s,
        img,
        pictureId,
        crop: { zoom: 1, cx: img.width / 2, cy: img.height / 2 },
        rev: s.rev + 1,
        ideas: undefined,
        ideasFor: undefined,
      }));
    } catch {
      onError('bad-photo');
    }
  };

  const lengths = sceneLengths(budget);
  const ideas = scene.ideas;
  return (
    <div className="m-scene">
      <div className="m-scene-head">
        <strong>{frame.label}</strong>
        {frame.hint ? <small>{frame.hint}</small> : null}
      </div>
      {scene.img ? (
        <CropPreview img={scene.img} aspect={aspect} crop={scene.crop} onCrop={(crop) => onScene((s) => ({ ...s, crop, rev: s.rev + 1 }))} />
      ) : null}
      <label className={`c-btn m-big${scene.img ? '' : ' is-primary'}`}>
        {scene.img ? 'Choose a different picture' : 'Choose a picture'}
        <input
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
      {scene.img ? (
        <>
          <span className="m-label">What should happen in this picture?</span>
          {ideas === 'loading' ? <p className="c-note">Looking at your picture for ideas…</p> : null}
          {Array.isArray(ideas) ? (
            <div className="m-chips">
              {ideas.map((i) => (
                <button key={i} type="button" className={`c-btn m-chip${scene.wish === i ? ' is-on' : ''}`} onClick={() => onScene((s) => ({ ...s, wish: i }))}>
                  {i}
                </button>
              ))}
            </div>
          ) : null}
          <textarea
            className="m-text"
            rows={2}
            maxLength={300}
            placeholder="e.g. Steam curls up from the pot and the lid gently rattles"
            value={scene.wish}
            onChange={(e) => {
              const wish = e.target.value;
              onScene((s) => ({ ...s, wish }));
            }}
          />
          <label className="m-length">
            <span>
              How long: <strong>{scene.seconds} seconds</strong> · about {money(scenePrice(budget, scene))}
            </span>
            <input
              type="range"
              min={lengths[0] ?? DEFAULT_SECONDS}
              max={lengths[lengths.length - 1] ?? DEFAULT_SECONDS}
              step={1}
              value={scene.seconds}
              onChange={(e) => {
                const seconds = Number(e.target.value);
                onScene((s) => ({ ...s, seconds }));
              }}
            />
          </label>
        </>
      ) : null}
    </div>
  );
}

/**
 * The video prompt Claude wrote for one scene, exactly as it will go to the video maker, with a box
 * to say how it should change. It is written as soon as the card shows (about a cent each time).
 */
export function ScenePromptCard({
  frame,
  scene,
  onScene,
  onBudget,
}: {
  frame: FrameSlot;
  scene: Scene;
  onScene: SceneChange;
  onBudget: (budget: MagicBudget) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [change, setChange] = useState('');
  const [error, setError] = useState<MagicErrorCode | null>(null);
  const fresh = promptFresh(scene);
  const asked = useRef('');

  const write = async (withChange?: string) => {
    if (!sceneSent(scene) || !scene.wish.trim()) return;
    const key = promptKey(scene);
    asked.current = key;
    setBusy(true);
    setError(null);
    try {
      const revise = withChange && fresh ? { current: scene.prompt!, change: withChange } : {};
      const r = await writeMagicScene({ photoId: scene.photoId!, wish: scene.wish.trim(), frameLabel: frame.label, ...revise });
      onBudget(r.budget);
      onScene((s) => (promptKey(s) === key ? { ...s, prompt: r.prompt, promptFor: key } : s));
      if (withChange) setChange('');
    } catch (e) {
      setError(errorCode(e));
      if (e instanceof MagicError && e.code === 'over-budget') void getMagicBudget().then(onBudget, () => undefined);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!fresh && sceneSent(scene) && asked.current !== promptKey(scene)) void write();
    }, [fresh, scene.photoId, scene.sentRev, scene.rev, scene.wish]);

  return (
    <div className="m-prompt">
      <div className="m-prompt-head">
        {scene.stillUrl ? <img className="m-prompt-still" src={scene.stillUrl} alt="" style={{ aspectRatio: String(modelAspect(frame)) }} /> : null}
        <div>
          <strong>{frame.label}</strong>
          <small>
            {scene.seconds} seconds · {scene.wish.trim()}
          </small>
        </div>
      </div>
      {fresh ? <p className="m-prompt-text">{scene.prompt}</p> : null}
      {busy ? <p className="c-note">✨ Writing the scene…</p> : null}
      {error ? (
        <p className="c-error" role="alert">
          {MAGIC_ERROR_TEXT[error]}
        </p>
      ) : null}
      {!fresh && !busy && error && error !== 'no-keys' && error !== 'over-budget' ? (
        <button className="c-btn" onClick={() => void write()}>
          Try again
        </button>
      ) : null}
      {fresh ? (
        <>
          <span className="m-label">Want it different? Say how:</span>
          <textarea
            className="m-text"
            rows={2}
            maxLength={300}
            placeholder="e.g. Make the steam thicker and slower"
            value={change}
            onChange={(e) => setChange(e.target.value)}
          />
          <div className="m-row">
            <button className="c-btn is-primary" disabled={busy || !change.trim()} onClick={() => void write(change.trim())}>
              ✨ Change it
            </button>
            <button className="c-btn" disabled={busy} onClick={() => void write()}>
              Start again from my words
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** What starting a remade scene hands back, to be followed on the page. */
export interface StartedScene {
  jobId: string;
  photoId: string;
  wish: string;
  prompt: string;
  seconds: number;
}

/**
 * "Remake this scene" / "Make a moving photo" for one frame: the same picture → describe → prompt
 * steps as a new page, then one loop is started and the sheet closes; the page shows the wand in
 * that frame until the loop drops in.
 */
export function MagicSceneSheet({
  layout,
  frame,
  from,
  budget,
  onBudget,
  onStarted,
  onClose,
}: {
  layout: LayoutDef;
  frame: FrameSlot;
  /** The scene this frame was made from, to start from the same picture and words. */
  from?: { photoId: string; wish: string; seconds: number; prompt?: string } | undefined;
  budget: MagicBudget;
  onBudget: (budget: MagicBudget) => void;
  onStarted: (started: StartedScene) => void;
  onClose: () => void;
}) {
  const [scene, setScene] = useState<Scene | null>(from ? null : emptyScene());
  const [step, setStep] = useState<'scene' | 'prompt'>('scene');
  const [error, setError] = useState<MagicErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const change: SceneChange = (fn) => setScene((s) => (s ? fn(s) : s));

  useEffect(() => {
    if (!from) return;
    let cancelled = false;
    sceneFromPhoto(from.photoId, from.wish, from.seconds, from.prompt).then(
      (s) => !cancelled && setScene(s),
      // The picture is gone from the tablet (they're kept 14 days): start from a fresh one.
      () => !cancelled && setScene({ ...emptyScene(from.seconds), wish: from.wish }),
    );
    return () => {
      cancelled = true;
    };
    }, []);

  const price = scene ? scenePrice(budget, scene) : 0;
  const start = async () => {
    if (!scene || !promptFresh(scene)) return;
    setBusy(true);
    setError(null);
    try {
      const s = await startMagicVideos({
        templates: [layout.id],
        clips: [{ photoId: scene.photoId!, frameLabel: frame.label, seconds: scene.seconds, wish: scene.wish.trim(), prompt: scene.prompt! }],
      });
      onBudget(s.budget);
      onStarted({ jobId: s.jobIds[0]!, photoId: scene.photoId!, wish: scene.wish.trim(), prompt: scene.prompt!, seconds: scene.seconds });
    } catch (e) {
      setError(errorCode(e));
      if (e instanceof MagicError && e.code === 'over-budget') void getMagicBudget().then(onBudget, () => undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="m-overlay" role="dialog" aria-label={`Make a moving picture for ${frame.label}`}>
      <div className="m-wrap">
        <div className="m-top">
          {step === 'prompt' ? (
            <button className="c-btn" onClick={() => { setError(null); setStep('scene'); }}>← Back</button>
          ) : (
            <span />
          )}
          <button className="c-btn" onClick={onClose}>Close</button>
        </div>
        <h2 className="m-h">{step === 'scene' ? frame.label : 'Your scene'}</h2>
        {!scene ? <p className="m-p">Getting your picture…</p> : null}
        {scene && step === 'scene' ? (
          <>
            <p className="m-p">Choose the picture, say what should happen, and how long it should last.</p>
            <SceneForm frame={frame} scene={scene} onScene={change} budget={budget} onError={setError} />
            {error ? <p className="c-error" role="alert">{MAGIC_ERROR_TEXT[error]}</p> : null}
            <button
              className="c-btn is-primary m-big"
              disabled={!scene.img || !scene.wish.trim() || !sceneSent(scene)}
              onClick={() => {
                setError(null);
                setStep('prompt');
                getMagicBudget().then(onBudget, () => undefined); // what's left may have changed since this page opened
              }}
            >
              {scene.img && scene.wish.trim() && !sceneSent(scene) ? 'Getting your picture ready…' : 'Next'}
            </button>
          </>
        ) : null}
        {scene && step === 'prompt' ? (
          <>
            <p className="m-p">This is exactly what the moving-picture maker will be asked for.</p>
            <ScenePromptCard frame={frame} scene={scene} onScene={change} onBudget={onBudget} />
            <p className="m-p">
              You have <strong>{money(budget.leftCents)}</strong> left this month.
            </p>
            {error ? <p className="c-error" role="alert">{MAGIC_ERROR_TEXT[error]}</p> : null}
            <button className="c-btn is-primary m-big" disabled={busy || !promptFresh(scene) || price > budget.leftCents} onClick={() => void start()}>
              {busy ? 'Starting…' : `🪄 Make it · about ${money(price)}`}
            </button>
            {price > budget.leftCents ? <p className="c-error">{MAGIC_ERROR_TEXT['over-budget']}</p> : (
              <p className="c-note">It takes about 2 minutes and drops into its frame by itself. The price is put back if it fails.</p>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
