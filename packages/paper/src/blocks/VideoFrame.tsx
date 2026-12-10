import type { CSSProperties } from 'react';

/** A looping, muted video cut into the page. Empty frames show a paper-toned placeholder. */
export function VideoFrame({
  src,
  className = '',
  style,
}: {
  src: string | undefined;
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
      ) : (
        <div className="dp-frame-empty">Pick a video</div>
      )}
    </div>
  );
}
