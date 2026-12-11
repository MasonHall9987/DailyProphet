import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';

/**
 * Text that shrinks until it fits its box, so any headline Mom types stays inside
 * the layout. `max` is the starting font size in px. Re-fits once web fonts finish
 * loading, because the fallback font has different widths.
 */
export function FitText({
  text,
  node,
  max,
  min = 18,
  className = '',
  style,
}: {
  text: string;
  /** Shown instead of `text` when given (e.g. one letter in another colour); `text` still drives the fit. */
  node?: ReactNode;
  max: number;
  min?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      let size = max;
      el.style.fontSize = `${size}px`;
      while (size > min && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) {
        size -= 2;
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    let live = true;
    const refit = () => {
      if (live) fit();
    };
    void document.fonts?.ready.then(refit);
    document.fonts?.addEventListener?.('loadingdone', refit);
    return () => {
      live = false;
      document.fonts?.removeEventListener?.('loadingdone', refit);
    };
  }, [text, max, min]);

  return (
    <div ref={ref} className={`dp-fit ${className}`} style={style}>
      {node ?? text}
    </div>
  );
}
