import { LAYOUTS, newPage, type LayoutDef, type SavedPage } from '@dp/paper';
import { useEffect, useRef, useState } from 'react';
import {
  MAGIC_ERROR_TEXT,
  MagicError,
  getMagicBudget,
  getMagicIdeas,
  resolveVideos,
  startMagicVideos,
  videoFits,
  writeMagicWords,
  type MagicBudget,
  type MagicErrorCode,
  type MagicSlot,
} from './api';
import type { Ctx } from './ctx';
import { money } from './magicCommon';
import { saveMagicPage } from './magicPending';
import { ScenePromptCard, SceneForm, emptyScene, promptFresh, scenePrice, sceneSent, type Scene } from './magicScene';
import { freshName, nameFromHeadline } from './pageNames';

type Step = 'template' | 'scenes' | 'prompts' | 'making';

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

/** What the words are written from: her story if she gave one, otherwise what she said about each picture. */
function pageIdea(story: string, layout: LayoutDef, scenes: Record<string, Scene>): string {
  if (story.trim()) return story.trim().slice(0, 600);
  return layout.frames
    .map((f) => `${f.label}: ${scenes[f.id]?.wish.trim() ?? ''}`)
    .join('\n')
    .slice(0, 600);
}

/**
 * "Make a new page", scene by scene: pick a template from its example page, give each video frame a
 * picture, what should happen in it and how long, check (and change) the prompt written for each,
 * then the words are written, the loops are started and the page opens in the editor, where each
 * frame shows a waving wand until its loop drops in.
 */
export function MagicPageWizard({ ctx, budget, onBudget, onClose }: Props) {
  const [step, setStep] = useState<Step>('template');
  const [layout, setLayout] = useState<LayoutDef | null>(null);
  const [scenes, setScenes] = useState<Record<string, Scene>>({});
  const [story, setStory] = useState('');
  const [pageIdeas, setPageIdeas] = useState<string[] | 'loading' | 'none' | null>(null);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<MagicErrorCode | null>(null);
  // Work already done and paid for in this go, so Try again never repeats (or re-charges) it.
  const written = useRef<{ key: string; text: Record<string, string> } | null>(null);
  const started = useRef<{ key: string; jobIds: string[] } | null>(null);
  const pageIdeasFor = useRef('');

  const frames = layout?.frames ?? [];
  const sceneOf = (frameId: string) => scenes[frameId] ?? emptyScene();
  const changeScene = (frameId: string) => (fn: (s: Scene) => Scene) =>
    setScenes((all) => ({ ...all, [frameId]: fn(all[frameId] ?? emptyScene()) }));
  const fail = (e: unknown) => setError(e instanceof MagicError ? e.code : 'failed');
  const total = frames.reduce((sum, f) => sum + scenePrice(budget, sceneOf(f.id)), 0) + budget.wordsCents;

  const allSent = frames.length > 0 && frames.every((f) => sceneSent(sceneOf(f.id)));
  const allDescribed = frames.every((f) => sceneOf(f.id).wish.trim());
  const allPictures = frames.length > 0 && frames.every((f) => sceneOf(f.id).img);
  const allPrompts = frames.length > 0 && frames.every((f) => promptFresh(sceneOf(f.id)));

  // Three ideas for the whole page, once every picture is on the tablet (again if a picture changes).
  const photosKey = allSent ? frames.map((f) => sceneOf(f.id).pictureId).join() : '';
  useEffect(() => {
    if (!layout || !photosKey || pageIdeasFor.current === photosKey) return;
    pageIdeasFor.current = photosKey;
    setPageIdeas('loading');
    getMagicIdeas(layout.frames.map((f) => scenes[f.id]!.photoId!), 'page', layout.name).then(
      (ideas) => pageIdeasFor.current === photosKey && setPageIdeas(ideas),
      () => pageIdeasFor.current === photosKey && setPageIdeas('none'),
    );
  }, [layout, photosKey, scenes]);

  const pickTemplate = (l: LayoutDef) => {
    if (layout?.id !== l.id) {
      setScenes({});
      setPageIdeas(null);
      pageIdeasFor.current = '';
    }
    setLayout(l);
    setError(null);
    setStep('scenes');
  };

  const toPrompts = async () => {
    setError(null);
    setStep('prompts');
    try {
      onBudget(await getMagicBudget());
    } catch {
      /* the numbers on screen are good enough */
    }
  };

  /** Words first (cheap), then the loops (the money), then the page itself. */
  const make = async () => {
    if (!layout || !allPrompts) return;
    setError(null);
    setStep('making');
    const idea = pageIdea(story, layout, scenes);
    const clips = layout.frames.map((f) => {
      const s = scenes[f.id]!;
      return { frameId: f.id, photoId: s.photoId!, frameLabel: f.label, seconds: s.seconds, wish: s.wish.trim(), prompt: s.prompt! };
    });
    const clipsKey = JSON.stringify(clips);
    try {
      if (written.current?.key !== idea) {
        setProgress('Writing your headlines…');
        const w = await writeMagicWords({ idea, layoutName: layout.name, slots: slotsFor(layout) });
        written.current = { key: idea, text: w.text };
        onBudget(w.budget);
      }
      if (started.current?.key !== clipsKey) {
        setProgress('Starting your moving pictures…');
        const s = await startMagicVideos({ templates: [layout.id], clips: clips.map(({ frameId: _f, ...c }) => c) });
        started.current = { key: clipsKey, jobIds: s.jobIds };
        onBudget(s.budget);
      }
      setProgress('Laying out your page…');
      const words = written.current!.text;
      const text = Object.fromEntries(layout.textSlots.map((s) => [s.id, (words[s.id] ?? s.default).slice(0, s.maxLength)]));
      const headline = headlineSlot(layout);
      const name = freshName(nameFromHeadline(headline ? (text[headline.id] ?? '') : '') || layout.name, ctx.state.pages);
      const page = { ...newPage(layout, name), text };
      await ctx.update((s) => ({ ...s, pages: [...s.pages, page] }));
      const jobIds = started.current!.jobIds;
      saveMagicPage(page.id, {
        idea,
        layoutName: layout.name,
        clips: clips.map((c, i) => ({ ...c, jobId: jobIds[i]! })),
      });
      onClose();
      ctx.go(`/page/${encodeURIComponent(page.id)}`);
    } catch (e) {
      fail(e);
      if (e instanceof MagicError && e.code === 'over-budget') void getMagicBudget().then(onBudget, () => undefined);
    }
  };

  const back: Partial<Record<Step, Step>> = { scenes: 'template', prompts: 'scenes' };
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
            <p className="m-p">Here is an example of each. Tap the one you&rsquo;d like to make.</p>
            <div className="m-templates">
              {LAYOUTS.map((l) => (
                <ExampleCard key={l.id} ctx={ctx} layout={l} onPick={() => pickTemplate(l)} />
              ))}
            </div>
          </>
        ) : null}

        {step === 'scenes' && layout ? (
          <>
            <h2 className="m-h">Your {frames.length === 1 ? 'picture' : 'pictures'}</h2>
            <p className="m-p">
              {frames.length === 1 ? 'Choose the picture for your page' : 'Choose a picture for each place on your page'}, then say what should
              happen in it.
            </p>
            <div className="m-pagepreview" aria-label="How your page will look">
              <layout.Component
                text={Object.fromEntries(layout.textSlots.map((s) => [s.id, s.default]))}
                videos={{}}
                stills={Object.fromEntries(frames.map((f) => [f.id, scenes[f.id]?.stillUrl ? { src: scenes[f.id]!.stillUrl } : undefined]))}
              />
            </div>
            {frames.map((f) => (
              <SceneForm key={f.id} frame={f} scene={sceneOf(f.id)} onScene={changeScene(f.id)} budget={budget} onError={setError} />
            ))}
            {allPictures ? (
              <div className="m-scene">
                <span className="m-label">What&rsquo;s the page about? (you can leave this empty)</span>
                {pageIdeas === 'loading' ? <p className="c-note">Looking at your pictures for ideas…</p> : null}
                {Array.isArray(pageIdeas) ? (
                  <div className="m-chips">
                    {pageIdeas.map((i) => (
                      <button key={i} type="button" className={`c-btn m-chip${story === i ? ' is-on' : ''}`} onClick={() => setStory(i)}>
                        {i}
                      </button>
                    ))}
                  </div>
                ) : null}
                <textarea
                  className="m-text"
                  rows={2}
                  maxLength={200}
                  placeholder="e.g. Dad caught stealing cookies at Christmas"
                  value={story}
                  onChange={(e) => setStory(e.target.value)}
                />
                <p className="c-note">Left empty, the headlines are written from what you said about the {frames.length === 1 ? 'picture' : 'pictures'}.</p>
              </div>
            ) : null}
            {errorBox}
            <button className="c-btn is-primary m-big" disabled={!allPictures || !allDescribed || !allSent} onClick={() => void toPrompts()}>
              {allPictures && allDescribed && !allSent ? 'Getting your pictures ready…' : 'Next'}
            </button>
          </>
        ) : null}

        {step === 'prompts' && layout ? (
          <>
            <h2 className="m-h">Your {frames.length === 1 ? 'scene' : 'scenes'}</h2>
            <p className="m-p">This is exactly what the moving-picture maker will be asked for. Change anything you like.</p>
            {frames.map((f) => (
              <ScenePromptCard key={f.id} frame={f} scene={sceneOf(f.id)} onScene={changeScene(f.id)} onBudget={onBudget} />
            ))}
            <p className="m-p">
              Your page costs about <strong>{money(total)}</strong>. You have <strong>{money(budget.leftCents)}</strong> left this month.
            </p>
            {errorBox}
            <button className="c-btn is-primary m-big" disabled={!allPrompts || total > budget.leftCents} onClick={() => void make()}>
              🪄 Make my page · about {money(total)}
            </button>
            {total > budget.leftCents ? (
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
                  <button className="c-btn is-primary m-big" onClick={() => void make()}>
                    Try again
                  </button>
                ) : null}
                <button className="c-btn m-big" onClick={() => { setError(null); setStep('prompts'); }}>
                  Back to my scenes
                </button>
              </>
            ) : (
              <>
                <div className="m-owls" aria-hidden>
                  🪄
                </div>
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

/**
 * A template shown as its default page (the example Mason set up), with its own words and loops.
 * An empty frame borrows a loop that fits the template, so every example moves.
 */
function ExampleCard({ ctx, layout, onPick }: { ctx: Ctx; layout: LayoutDef; onPick: () => void }) {
  const page: SavedPage = ctx.state.pages.find((p) => p.id === layout.id) ?? newPage(layout, layout.name, layout.id);
  const videos = resolveVideos(page, ctx.library);
  const spare = ctx.library.filter((v) => v.status === 'ready' && videoFits(v, layout.id));
  layout.frames.forEach((f, i) => {
    if (!videos[f.id] && spare.length > 0) videos[f.id] = spare[i % spare.length]!.url;
  });
  const text = Object.fromEntries(layout.textSlots.map((s) => [s.id, page.text[s.id] ?? s.default]));
  return (
    <button className="m-template" onClick={onPick}>
      <div className="c-thumb">
        <layout.Component text={text} videos={videos} />
      </div>
      <strong>{layout.name}</strong>
      <small>{layout.frames.length === 1 ? '1 moving picture' : `${layout.frames.length} moving pictures`}</small>
    </button>
  );
}
