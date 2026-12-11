import type { CSSProperties, ReactNode } from 'react';
import { FILLER } from './filler';

/** Unreadable decorative columns. `words` limits how much text the box starts with. */
export function Filler({ className = '', style, cols = 1, size = 15, offset = 0 }: { className?: string; style?: CSSProperties; cols?: number; size?: number; offset?: number }) {
  return (
    <div
      className={`dp-filler dp-black ${className}`}
      style={{ columnCount: cols, fontSize: size, ...style }}
      aria-hidden
    >
      {FILLER.slice(offset)}
    </div>
  );
}

/** Readable story text, flowed into newspaper columns and clipped at the box edge. */
export function Story({ text, className = '', style, cols = 1, size = 24 }: { text: string; className?: string; style?: CSSProperties; cols?: number; size?: number }) {
  return (
    <div className={`dp-story dp-fell ${className}`} style={{ columnCount: cols, fontSize: size, ...style }}>
      {text.split(/\n+/).map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </div>
  );
}

/** A big boxed first letter, like the "H" and "D" blocks in the old front pages. */
export function DropCap({ letter, className = '', style }: { letter: string; className?: string; style?: CSSProperties }) {
  return (
    <div className={`dp-dropcap dp-display ${className}`} style={style}>
      {letter.slice(0, 1).toUpperCase()}
    </div>
  );
}

/** Text running top to bottom, for the tall side headlines. */
export function VerticalText({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={`dp-vertical ${className}`} style={style}>
      {children}
    </div>
  );
}

/** A bordered classified box: title over small text. */
export function AdBox({ title, text, className = '', style }: { title: string; text?: string; className?: string; style?: CSSProperties }) {
  return (
    <div className={`dp-ad ${className}`} style={style}>
      <div className="dp-ad-title dp-jenna">{title}</div>
      {text ? <div className="dp-ad-text dp-fell">{text}</div> : null}
    </div>
  );
}

/** The footer "opinion 3 — jobs 5 — …" strip. */
export function PageIndex({ items, className = '', style }: { items: [string, string][]; className?: string; style?: CSSProperties }) {
  return (
    <div className={`dp-index dp-jenna ${className}`} style={style}>
      {items.map(([label, page]) => (
        <span key={label}>
          {label} <b>{page}</b>
        </span>
      ))}
    </div>
  );
}

/** A printer's pointing hand (a picture with a see-through background). `flip` points left. */
export function PointingHand({ className = '', style, flip = false }: { className?: string; style?: CSSProperties; flip?: boolean }) {
  return <div className={`dp-hand ${className}`} style={{ transform: flip ? 'scaleX(-1)' : undefined, ...style }} aria-hidden />;
}

/** The Daily Prophet logo: an owl on the DP shield, holding scrolls (a picture with a see-through background). */
export function Crest({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return <div className={`dp-crest ${className}`} style={style} aria-hidden />;
}
