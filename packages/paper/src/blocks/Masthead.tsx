import type { CSSProperties } from 'react';
import { Crest } from './Decor';
import { FitText } from './FitText';

/** The newspaper's name across the top, with the crest and tagline. */
export function Masthead({ className = '', style, tagline = "THE WIZARDING WORLD'S BEGUILING BROADSHEET OF CHOICE" }: { className?: string; style?: CSSProperties; tagline?: string }) {
  return (
    <div className={`dp-mast ${className}`} style={style}>
      <Crest className="dp-mast-crest" />
      <div className="dp-mast-the dp-black">The</div>
      <FitText text="DAILY PROPHET" max={200} min={60} className="dp-mast-name dp-jenna" />
      <div className="dp-mast-tag dp-jenna">★ {tagline} ★</div>
    </div>
  );
}
