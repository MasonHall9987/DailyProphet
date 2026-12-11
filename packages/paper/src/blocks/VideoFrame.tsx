import type { CSSProperties } from 'react';
import type { FrameStill } from '../types';

/**
 * A looping, muted video cut into the page. Empty frames show a paper-toned placeholder, or (on the
 * control page) the still picture that is becoming this frame's moving picture, with a waving wand
 * while it is being made.
 */
export function VideoFrame({
  src,
  still,
  className = '',
  style,
}: {
  src: string | undefined;
  still?: FrameStill | undefined;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={`dp-frame ${className}`} style={style}>
      {src ? (
        <video
          key={src}
          src={src}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
        />
      ) : still?.src ? (
        <img className="dp-frame-still" src={still.src} alt="" />
      ) : (
        <div className="dp-frame-empty">Pick a video</div>
      )}
      {still?.making ? (
        <div className="dp-frame-making" role="status">
          <span className="dp-wand" aria-hidden>
            🪄
          </span>
          <span className="dp-sparkles" aria-hidden>
            <i>✦</i>
            <i>✧</i>
            <i>✦</i>
            <i>✧</i>
          </span>
          <span className="dp-making-text">Making your moving picture…</span>
        </div>
      ) : null}
    </div>
  );
}
