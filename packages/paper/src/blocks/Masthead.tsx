import type { CSSProperties } from 'react';
import { Crest } from './Decor';
import { FitText } from './FitText';

const WORDS = 'spellbind conjure enchant divinate';

/**
 * The newspaper's name across the top: ruled lines with a script "the" breaking the top one
 * and a gold "P" in PROPHET, the winged crest and its tiny Latin-ish lines on the left, the
 * "No. X" stamp and spell words on the right, and the tagline between a second pair of rules.
 */
export function Masthead({
  className = '',
  style,
  tagline = "THE WIZARD WORLD'S BEGUILING BROADSHEET OF CHOICE",
}: {
  className?: string;
  style?: CSSProperties;
  tagline?: string;
}) {
  return (
    <div className={`dp-mast ${className}`} style={style}>
      <Crest className="dp-mast-crest" />
      <div className="dp-mast-small dp-mast-bewitch dp-fell">bewitch &nbsp;populo</div>
      <div className="dp-mast-small dp-mast-pax dp-fell">pallens plagus venenis pax</div>

      <div className="dp-mast-rule dp-mast-rule-l" />
      <div className="dp-mast-rule dp-mast-rule-r" />
      <div className="dp-mast-the dp-fell">
        the
        <svg viewBox="0 0 60 70" aria-hidden>
          <path d="M14 6 C4 26 6 52 30 56 C46 58 52 44 42 38 C34 33 26 40 33 47" />
        </svg>
      </div>
      <div className="dp-mast-no dp-jenna">No. X</div>
      <div className="dp-mast-small dp-mast-words dp-fell">{WORDS}</div>

      <FitText
        text="DAILY PROPHET"
        node={
          <span>
            DAILY <span className="dp-mast-p">P</span>ROPHET
          </span>
        }
        max={200}
        min={60}
        className="dp-mast-name dp-jenna"
      />

      <FitText text={`★ ${tagline} ★`} max={24} min={12} className="dp-mast-tag dp-jenna" />
      <div className="dp-mast-rule dp-mast-rule-b" />
      <div className="dp-mast-small dp-mast-words-flip dp-fell">{WORDS}</div>
    </div>
  );
}
