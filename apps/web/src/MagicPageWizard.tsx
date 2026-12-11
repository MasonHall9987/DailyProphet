import { LAYOUTS, newPage, type LayoutDef } from '@dp/paper';
import { useCallback, useRef, useState } from 'react';
import {
  MAGIC_ERROR_TEXT,
  MagicError,
  getMagicBudget,
  getMagicIdeas,
  startMagicVideos,
  uploadMagicPhoto,
  writeMagicWords,
  type MagicBudget,
  type MagicErrorCode,
  type MagicSlot,
} from './api';
import type { Ctx } from './ctx';
import { CropPreview, exportCrop, modelAspect, money, type Crop } from './magicCommon';
import { saveMagicPage } from './magicPending';
import { freshName, nameFromHeadline } from './pageNames';

type Step = 'template' | 'pictures' | 'idea' | 'price' | 'making';

interface Pic {
  img: ImageBitmap;
  crop: Crop;
  /** Bumped whenever the picture or its crop changes, so we know when it needs sending again. */
  rev: number;
  photoId?: string;
  sentRev?: number;
}

interface Props {
  ctx: Ctx;
  budget: MagicBudget;
  onBudget: (budget: MagicBudget) => void;
  onClose: () => void;
}

/** The slot a page is named after. */
const headlineSlot = (layout: LayoutDef) =>
  layout.textSlots.find((s) => s.id === 'headline' || s.id === 'title') ?? layout.textSlots[0];

const slotsFor = (layout: LayoutDef): MagicSlot[] =>
  layout.textSlots.map((s) => ({ id: s.id, label: s.label, maxLength: s.maxLength, multiline: !!s.multiline, example: s.default }));

/**
 * "Make a new page": pick a template, add a picture for each of its video frames, say what the page is
 * about, and the tablet's helpers write the words and start a moving loop for every frame. It ends in
 * the normal page editor, where the loops drop into their frames as they finish.
 */
export function MagicPageWizard({ ctx, budget, onBudget, onClose }: Props) {
  const [step, setStep] = useState<Step>('template');
  const [layout, setLayout] = useState<LayoutDef | null>(null);
  const [pics, setPics] = useState<Record<string, Pic>>({});
  const [ideas, setIdeas] = useState<string[] | 'loading' | 'none'>('loading');
  const [idea, setIdea] = useState('');
  const [seconds, setSeconds] = useState<number | null>(null);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<MagicErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  // Work already done and paid for in this go, so Try again never repeats (or re-charges) it.
  const written = useRef<Record<string, string> | null>(null);
  const started = useRef<string[] | null>(null);
  const ideasFor = useRef('');

  // The words depend on the idea, so a new idea means writing them again.
  const changeIdea = (text: string) => {
    written.current = null;
    setIdea(text);
  };

  const price = (s: number) => budget.prices[String(s)] ?? 0;
  const lengths = Object.keys(budget.prices).map(Number).sort((a, b) => a - b);
  const frames = layout?.frames ?? [];
  const total = (s: number) => price(s) * frames.length + budget.wordsCents;
  const fail = (e: unknown) => setError(e instanceof MagicError ? e.code : 'failed');

  const pickTemplate = (l: LayoutDef) => {
    if (layout?.id !== l.id) {
      setPics({});
      setIdeas('loading');
      ideasFor.current = '';
    }
    setLayout(l);
    setError(null);
    setStep('pictures');
  };

  const choose = async (frameId: string, file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const img = await createImageBitmap(file);
      setPics((p) => ({ ...p, [frameId]: { img, crop: { zoom: 1, cx: img.width / 2, cy: img.height / 2 }, rev: (p[frameId]?.rev ?? 0) + 1 } }));
    } catch {
      setError('bad-photo');
    }
  };

  const setCrop = (frameId: string, crop: Crop) =>
    setPics((p) => (p[frameId] ? { ...p, [frameId]: { ...p[frameId]!, crop, rev: p[frameId]!.rev + 1 } } : p));

  const loadIdeas = useCallback(async (l: LayoutDef, photoIds: string[]) => {
    setIdeas('loading');
    try {
      setIdeas(await getMagicIdeas(photoIds, 'page', l.name));
    } catch (e) {
      setIdeas('none'); // the ideas are a nicety: she can always write her own
      if (e instanceof MagicError && e.code !== 'failed') setError(e.code);
    }
  }, []);

  const toIdea = async () => {
    if (!layout) return;
    setBusy(true);
    setError(null);
    try {
      const next = { ...pics };
      for (const f of layout.frames) {
        const pic = next[f.id]!;
        if (pic.photoId && pic.sentRev === pic.rev) continue; // already on the tablet, unchanged
        const sent = await uploadMagicPhoto(await exportCrop(pic.img, modelAspect(f), pic.crop), modelAspect(f));
        next[f.id] = { ...pic, photoId: sent.photoId, sentRev: pic.rev };
      }
      setPics(next);
      const ids = layout.frames.map((f) => next[f.id]!.photoId!);
      setStep('idea');
      if (ideasFor.current !== ids.join()) {
        ideasFor.current = ids.join();
        void loadIdeas(layout, ids);
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const toPrice = async () => {
    setError(null);
    setStep('price');
    try {
      onBudget(await getMagicBudget());
    } catch {
      /* the numbers on screen are good enough */
    }
  };

  /** Words first (cheap), then the loops (the money), then the page itself. */
  const make = async (secs: number) => {
    if (!layout) return;
    setSeconds(secs);
    setError(null);
    setStep('making');
    try {
      if (!written.current) {
        setProgress('Writing your headlines…');
        const w = await writeMagicWords({ idea: idea.trim(), layoutName: layout.name, slots: slotsFor(layout) });
        written.current = w.text;
        onBudget(w.budget);
      }
      if (!started.current) {
        setProgress('Starting your moving pictures…');
        const s = await startMagicVideos({
          wish: idea.trim(),
          seconds: secs,
          templates: [layout.id],
          clips: layout.frames.map((f) => ({ photoId: pics[f.id]!.photoId!, frameLabel: f.label })),
        });
        started.current = s.jobIds;
        onBudget(s.budget);
      }
      setProgress('Laying out your page…');
      const words = written.current;
      const text = Object.fromEntries(layout.textSlots.map((s) => [s.id, (words[s.id] ?? s.default).slice(0, s.maxLength)]));
      const headline = headlineSlot(layout);
      const name = freshName(nameFromHeadline(headline ? (text[headline.id] ?? '') : '') || layout.name, ctx.state.pages);
      const page = { ...newPage(layout, name), text };
      await ctx.update((s) => ({ ...s, pages: [...s.pages, page] }));
      saveMagicPage(page.id, {
        idea: idea.trim(),
        layoutName: layout.name,
        clips: layout.frames.map((f, i) => ({ jobId: started.current![i]!, frameId: f.id, frameLabel: f.label, photoId: pics[f.id]!.photoId!, seconds: secs })),
      });
      onClose();
      ctx.go(`/page/${encodeURIComponent(page.id)}`);
    } catch (e) {
      fail(e);
      if (e instanceof MagicError && e.code === 'over-budget') void getMagicBudget().then(onBudget, () => undefined);
    }
  };

  const back: Partial<Record<Step, Step>> = { pictures: 'template', idea: 'pictures', price: 'idea' };
  const allPictures = frames.length > 0 && frames.every((f) => pics[f.id]);
  const errorBox = error ? (
    <p className="c-error" role="alert">
      {MAGIC_ERROR_TEXT[error]}
    </p>
  ) : null;

  return (
    <div className="m-overlay" role="dialog" aria-label="Make a new page">
      <div className="m-wrap">
        <div className="m-top">
          {back[step] ? (
            <button className="c-btn" onClick={() => { setError(null); setStep(back[step]!); }}>← Back</button>
          ) : (
            <span />
          )}
          <button className="c-btn" onClick={onClose}>Close</button>
        </div>

        {step === 'template' ? (
          <>
            <h2 className="m-h">Which kind of page?</h2>
            <p className="m-p">Tap the one you like. You can change the words afterwards.</p>
            <div className="m-templates">
              {LAYOUTS.map((l) => (
                <button key={l.id} className="m-template" onClick={() => pickTemplate(l)}>
                  <div className="c-thumb">
                    <l.Component text={Object.fromEntries(l.textSlots.map((s) => [s.id, s.default]))} videos={{}} />
                  </div>
                  <strong>{l.name}</strong>
                  <small>{l.frames.length === 1 ? '1 picture' : `${l.frames.length} pictures`}</small>
                </button>
              ))}
            </div>
          </>
        ) : null}

        {step === 'pictures' && layout ? (
          <>
            <h2 className="m-h">Your {frames.length === 1 ? 'picture' : 'pictures'}</h2>
            <p className="m-p">
              {frames.length === 1
                ? `Choose the picture you made for your ${layout.name}.`
                : `Choose a picture for each place on your ${layout.name}.`}{' '}
              Drag it to line it up.
            </p>
            {frames.map((f) => {
              const pic = pics[f.id];
              return (
                <div key={f.id} className="m-pic">
                  <strong>{f.label}</strong>
                  {f.hint ? <small> {f.hint}</small> : null}
                  {pic ? <CropPreview img={pic.img} aspect={modelAspect(f)} crop={pic.crop} onCrop={(c) => setCrop(f.id, c)} /> : null}
                  <label className={`c-btn m-big${pic ? '' : ' is-primary'}`}>
                    {pic ? 'Choose a different picture' : 'Choose a picture'}
                    <input type="file" accept="image/*" hidden onChange={(e) => { void choose(f.id, e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                </div>
              );
            })}
            {errorBox}
            <button className="c-btn is-primary m-big" disabled={!allPictures || busy} onClick={() => void toIdea()}>
              {busy ? 'Sending…' : 'Next'}
            </button>
          </>
        ) : null}

        {step === 'idea' && layout ? (
          <>
            <h2 className="m-h">What&rsquo;s the story?</h2>
            <p className="m-p">Say what your page is about, in your own words. The headlines will be written for you.</p>
            {ideas === 'loading' ? <p className="c-note">Looking at your {frames.length === 1 ? 'picture' : 'pictures'} for ideas…</p> : null}
            {Array.isArray(ideas)
              ? ideas.map((i) => (
                  <button key={i} className={`c-btn m-big m-idea${idea === i ? ' is-on' : ''}`} onClick={() => changeIdea(i)}>
                    {i}
                  </button>
                ))
              : null}
            <textarea
              className="m-text"
              rows={3}
              maxLength={200}
              placeholder="e.g. Dad caught stealing cookies at Christmas"
              value={idea}
              onChange={(e) => changeIdea(e.target.value)}
            />
            {errorBox}
            <button className="c-btn is-primary m-big" disabled={!idea.trim()} onClick={() => void toPrice()}>
              Next
            </button>
          </>
        ) : null}

        {step === 'price' && layout ? (
          <>
            <h2 className="m-h">How long should the moving {frames.length === 1 ? 'picture' : 'pictures'} be?</h2>
            <p className="m-p">
              You have <strong>{money(budget.leftCents)}</strong> left this month.
              {frames.length > 1 ? ` That's ${frames.length} moving pictures, so the price is for all of them.` : ''}
            </p>
            {lengths.map((s) => (
              <button key={s} className="c-btn is-primary m-big" disabled={total(s) > budget.leftCents} onClick={() => void make(s)}>
                {s} seconds · about {money(total(s))}
              </button>
            ))}
            {lengths.every((s) => total(s) > budget.leftCents) ? (
              <p className="c-error">{MAGIC_ERROR_TEXT['over-budget']}</p>
            ) : (
              <p className="c-note">
                This includes writing the words. The price comes off this month&rsquo;s allowance when it starts, and is put back for any picture that fails.
              </p>
            )}
          </>
        ) : null}

        {step === 'making' ? (
          <>
            <h2 className="m-h">{error ? "That didn't work" : 'Making your page…'}</h2>
            {error ? (
              <>
                {errorBox}
                {error !== 'over-budget' && error !== 'no-keys' ? (
                  <button className="c-btn is-primary m-big" disabled={!seconds} onClick={() => void make(seconds!)}>
                    Try again
                  </button>
                ) : null}
                <button className="c-btn m-big" onClick={() => { setError(null); setStep('idea'); }}>Change the idea</button>
              </>
            ) : (
              <>
                <div className="m-owls" aria-hidden>🦉</div>
                <p className="m-p">{progress}</p>
                <p className="c-note">Next you&rsquo;ll see your page. The moving pictures take about 2 minutes and drop in by themselves.</p>
              </>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
