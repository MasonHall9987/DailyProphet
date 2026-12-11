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

/** A hand with a pointing finger, drawn in the paper's ink. `flip` points left. */
export function PointingHand({ className = '', style, flip = false }: { className?: string; style?: CSSProperties; flip?: boolean }) {
  return (
    <svg className={`dp-hand ${className}`} style={{ transform: flip ? 'scaleX(-1)' : undefined, ...style }} viewBox="0 0 220 80" aria-hidden>
      <rect x="2" y="20" width="46" height="42" rx="3" fill="currentColor" />
      <rect x="10" y="20" width="4" height="42" fill="#d8c391" />
      <rect x="20" y="20" width="4" height="42" fill="#d8c391" />
      <path d="M48 26 C70 20 92 24 108 28 L196 30 C214 31 214 46 196 47 L112 49 C104 60 80 66 48 58 Z" fill="currentColor" />
      <path d="M112 49 C118 58 108 66 98 62" fill="none" stroke="#d8c391" strokeWidth="2.5" />
      <path d="M118 44 L170 44" fill="none" stroke="#d8c391" strokeWidth="2" />
    </svg>
  );
}

/** The DP shield with outspread wings that sits beside the masthead. */
export function Crest({ className = '', style }: { className?: string; style?: CSSProperties }) {
  const wing =
    'M14 36 C2 18 -22 20 -38 40 C-26 38 -16 42 -10 50 C-24 48 -33 54 -37 66 C-24 62 -14 64 -8 70 C-20 73 -27 81 -29 92 C-16 84 -5 84 6 88 L14 70 Z';
  return (
    <svg className={`dp-crest ${className}`} style={style} viewBox="-42 0 204 150" aria-hidden>
      <path d={wing} fill="currentColor" />
      <path d={wing} fill="currentColor" transform="translate(120 0) scale(-1 1)" />
      <path d="M60 8 L108 22 V70 C108 104 86 128 60 142 C34 128 12 104 12 70 V22 Z" fill="#f1e6c8" stroke="currentColor" strokeWidth="5" />
      <path d="M60 8 V142" stroke="currentColor" strokeWidth="3" />
      <path d="M12 56 H108" stroke="currentColor" strokeWidth="3" />
      <rect x="12" y="22" width="48" height="34" fill="currentColor" opacity="0.9" />
      <rect x="60" y="56" width="48" height="40" fill="currentColor" opacity="0.9" />
      <text x="36" y="92" textAnchor="middle" fontSize="40" fontFamily="JenNA, serif" fill="currentColor">D</text>
      <text x="84" y="50" textAnchor="middle" fontSize="40" fontFamily="JenNA, serif" fill="#f1e6c8">P</text>
    </svg>
  );
}
