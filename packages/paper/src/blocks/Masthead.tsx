import type { CSSProperties } from 'react';
import { Crest } from './Decor';
import { FitText } from './FitText';

type Variant = 'wood' | 'stark' | 'blackletter';

/** The newspaper's name across the top, in three looks matching the reference pages. */
export function Masthead({ variant, className = '', style, tagline = "THE WIZARDING WORLD'S BEGUILING BROADSHEET OF CHOICE" }: { variant: Variant; className?: string; style?: CSSProperties; tagline?: string }) {
  if (variant === 'blackletter') {
    return (
      <div className={`dp-mast dp-mast-black ${className}`} style={style}>
        <div className="dp-mast-flourish" aria-hidden />
        <FitText text="The Daily Prophet" max={200} min={60} className="dp-mast-name dp-black" />
      </div>
    );
  }
  return (
    <div className={`dp-mast dp-mast-${variant} ${className}`} style={style}>
      <Crest className="dp-mast-crest" />
      <div className="dp-mast-the dp-black">The</div>
      <FitText text="DAILY PROPHET" max={200} min={60} className="dp-mast-name dp-jenna" />
      <div className="dp-mast-tag dp-jenna">★ {tagline} ★</div>
    </div>
  );
}
