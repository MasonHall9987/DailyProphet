import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type ReactNode } from 'react';

/** How long one page turn takes. */
export const TURN_MS = 1600;
/** Fold-line tilt at the start (the bottom corner lifts first) and at the end, in degrees. */
const TILT_START = 11;
const TILT_END = 3;
/** A little slow at the start (the paper catches), quick through the middle, settling at the end. */
const EASE = 'cubic-bezier(0.42, 0.05, 0.38, 1)';

export interface TurnHandle {
  /** Peel this slot's page away to the left, revealing whatever lies beneath. Resolves when done. */
  turn(): Promise<void>;
  /** True once every video on this page has enough data to play. */
  ready(): boolean;
  /**
   * Where the page's longest video is in its loop, in seconds, or null when the page has no
   * playing video of known length.
   */
  loop(): { t: number; remaining: number } | null;
  /** Start every video on this page again from its first frame. */
  restart(): void;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * One full-screen sheet that can be peeled away like a newspaper page. Two of these are stacked;
 * the upper one turns over the lower one, which is already fully rendered and playing.
 *
 * The page never gets cut up or redrawn. A fold line sweeps from the outer (right) edge across
 * to the spine (left), tilted so the bottom corner lifts first. Everything is built from a
 * tilted "frame" that moves along with the fold line:
 *   - a clip window left of the fold shows the page, held still by the inverse transform;
 *   - a second clip window shows the back of the sheet, mirrored across the fold, which is the
 *     part of the paper that has turned over;
 *   - a gradient strip right of the fold is the shadow the lifted paper throws on the page below.
 * Only transforms and opacity animate, so the compositor does all the work.
 */
export const PageSlot = forwardRef<TurnHandle, { w: number; h: number; z: number; children: ReactNode | null }>(
  function PageSlot({ w, h, z, children }, ref) {
    const root = useRef<HTMLDivElement>(null);
    const frame = useRef<HTMLDivElement>(null);
    const front = useRef<HTMLDivElement>(null);
    const flapWindow = useRef<HTMLDivElement>(null);
    const sheet = useRef<HTMLDivElement>(null);
    const shadow = useRef<HTMLDivElement>(null);
    const anims = useRef<Animation[]>([]);

    const reset = () => {
      anims.current.forEach((a) => a.cancel());
      anims.current = [];
      if (flapWindow.current) flapWindow.current.style.visibility = 'hidden';
      if (shadow.current) shadow.current.style.visibility = 'hidden';
    };

    // An emptied slot goes back to rest in the same commit that unmounts its page, so the old
    // page never flashes back over the new one.
    const empty = children === null;
    useLayoutEffect(() => {
      if (empty) reset();
    }, [empty]);

    useImperativeHandle(ref, () => ({
      ready() {
        const videos = Array.from(root.current?.querySelectorAll('video') ?? []);
        return videos.every((v) => v.readyState >= 3);
      },
      loop() {
        const videos = Array.from(root.current?.querySelectorAll('video') ?? []).filter(
          (v) => Number.isFinite(v.duration) && v.duration > 0 && !v.paused,
        );
        const main = videos.sort((a, b) => b.duration - a.duration)[0];
        if (!main) return null;
        return { t: main.currentTime, remaining: (main.duration - main.currentTime) / (main.playbackRate || 1) };
      },
      restart() {
        root.current?.querySelectorAll('video').forEach((v) => {
          v.currentTime = 0;
          void v.play().catch(() => undefined);
        });
      },
      turn() {
        reset();
        // The old page holds still while the new one decodes: pause its videos on the current frame.
        root.current?.querySelectorAll('video').forEach((v) => v.pause());
        if (flapWindow.current) flapWindow.current.style.visibility = 'visible';
        if (shadow.current) shadow.current.style.visibility = 'visible';

        const y = h / 2;
        const px0 = w + y * Math.tan(rad(TILT_START)) + 8;
        const px1 = -y * Math.tan(rad(TILT_END)) - 8;
        const pose = (px: number, tilt: number) => ({
          frame: `translate(${px}px, ${y}px) rotate(${tilt}deg)`,
          front: `rotate(${-tilt}deg) translate(${-px}px, ${-y}px)`,
          sheet: `scale(-1, 1) rotate(${-tilt}deg) translate(${-px}px, ${-y}px)`,
        });
        const a = pose(px0, TILT_START);
        const b = pose(px1, TILT_END);
        const opts: KeyframeAnimationOptions = { duration: TURN_MS, easing: EASE, fill: 'forwards' };
        const list: Animation[] = [
          frame.current!.animate([{ transform: a.frame }, { transform: b.frame }], opts),
          front.current!.animate([{ transform: a.front }, { transform: b.front }], opts),
          sheet.current!.animate([{ transform: a.sheet }, { transform: b.sheet }], opts),
          shadow.current!.animate(
            [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }],
            opts,
          ),
        ];
        anims.current = list;
        return Promise.all(list.map((x) => x.finished)).then(() => undefined);
      },
    }));

    const big = Math.round(h * 1.5);
    // At rest the fold sits just past the right edge, so the whole page shows, untilted.
    const restX = w + 2;
    const abs = { position: 'absolute' } as const;
    // A clip window whose right edge is the fold line: x in [-big, 0], y in [-big, big] of the frame.
    const windowStyle = { ...abs, left: -big, top: -big, width: big, height: big * 2, overflow: 'hidden' } as const;

    return (
      <div ref={root} style={{ ...abs, inset: 0, zIndex: z, overflow: 'hidden', visibility: empty ? 'hidden' : 'visible' }}>
        <div
          ref={frame}
          style={{ ...abs, left: 0, top: 0, width: 0, height: 0, transformOrigin: '0 0', willChange: 'transform', transform: `translate(${restX}px, ${h / 2}px)` }}
        >
          {/* The page, front side. */}
          <div style={windowStyle}>
            <div
              ref={front}
              style={{ ...abs, left: big, top: big, width: w, height: h, transformOrigin: '0 0', willChange: 'transform', transform: `translate(${-restX}px, ${-h / 2}px)` }}
            >
              {children}
            </div>
            {/* The paper starts to roll away from the page as it nears the fold. */}
            <div
              style={{ ...abs, right: 0, top: 0, bottom: 0, width: w * 0.07, background: 'linear-gradient(90deg, rgba(34,17,2,0), rgba(34,17,2,0.34))' }}
            />
          </div>

          {/* The part that has turned over: the back of the sheet, mirrored across the fold. */}
          <div ref={flapWindow} style={{ ...windowStyle, visibility: 'hidden' }}>
            <div
              ref={sheet}
              style={{
                ...abs,
                left: big,
                top: big,
                width: w,
                height: h,
                transformOrigin: '0 0',
                willChange: 'transform',
                transform: `scale(-1, 1) translate(${-restX}px, ${-h / 2}px)`,
                backgroundColor: '#cfba88',
                // Parchment, with the other side's print faintly showing through: lines of "text" in columns.
                backgroundImage: [
                  'repeating-linear-gradient(90deg, rgba(0,0,0,0) 0 11%, rgba(207,186,136,1) 11% 12.5%)',
                  'repeating-linear-gradient(0deg, rgba(70,40,10,0.11) 0 2px, rgba(70,40,10,0) 2px 9px)',
                  'radial-gradient(ellipse at 50% 45%, rgba(250,238,200,0.5), rgba(250,238,200,0) 72%)',
                ].join(', '),
                backgroundSize: `${w * 0.9}px 100%, 100% 100%, 100% 100%`,
                backgroundPosition: `${w * 0.05}px 0, 0 ${h * 0.12}px, 0 0`,
                backgroundRepeat: 'no-repeat, no-repeat, no-repeat',
                // Burnt edge like the front, and the shadow the flap throws on the page it lies over.
                boxShadow: 'inset 0 0 110px rgba(80,42,8,0.5), 0 0 60px 8px rgba(24,12,0,0.55)',
              }}
            />
            {/* The roll at the crease: shaded where it bends away, a highlight where it catches the light. */}
            <div
              style={{
                ...abs,
                right: 0,
                top: 0,
                bottom: 0,
                width: w * 0.16,
                background:
                  'linear-gradient(270deg, rgba(40,20,3,0.5) 0%, rgba(255,247,225,0.4) 20%, rgba(255,247,225,0.08) 55%, rgba(255,247,225,0) 100%)',
              }}
            />
          </div>

          {/* The shadow the lifted page casts on the one beneath. */}
          <div
            ref={shadow}
            style={{
              ...abs,
              left: 0,
              top: -big,
              width: w * 0.4,
              height: big * 2,
              visibility: 'hidden',
              opacity: 0,
              background: 'linear-gradient(90deg, rgba(24,12,0,0.55), rgba(24,12,0,0.22) 35%, rgba(24,12,0,0.06) 75%, rgba(24,12,0,0))',
            }}
          />
        </div>
      </div>
    );
  },
);
