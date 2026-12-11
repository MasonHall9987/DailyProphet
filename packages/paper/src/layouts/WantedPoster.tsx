import { FitText } from '../blocks/FitText';
import { Page } from '../blocks/Page';
import { VideoFrame } from '../blocks/VideoFrame';
import type { LayoutDef, PaperProps } from '../types';

/** Points of a six-pointed star in a 100 x 100 box: sharp tips, slightly pinched waist. */
const STAR_POINTS = Array.from({ length: 12 }, (_, i) => {
  const angle = (Math.PI / 6) * i - Math.PI / 2;
  const r = i % 2 === 0 ? 48 : 25;
  return `${(50 + r * Math.cos(angle)).toFixed(1)},${(50 + r * Math.sin(angle)).toFixed(1)}`;
}).join(' ');

function Star({ side }: { side: 'l' | 'r' }) {
  return (
    <svg className={`dp-wanted-star dp-wanted-star-${side}`} viewBox="0 0 100 100" aria-hidden>
      <polygon points={STAR_POINTS} fill="currentColor" />
    </svg>
  );
}

function WantedPosterPage({ text, videos, stills }: PaperProps) {
  return (
    <Page className="dp-paper dp-wanted">
      <FitText text={text.title ?? ''} max={150} className="dp-wanted-title dp-display" />
      <VideoFrame src={videos.photo} still={stills?.photo} className="dp-wanted-photo dp-sepia" />
      <div className="dp-wanted-plaque">
        <FitText text={text.caution ?? ''} max={46} className="dp-wanted-caution dp-jenna" />
        <FitText text={text.warning ?? ''} max={40} className="dp-wanted-warning dp-jenna" />
        <Star side="l" />
        <Star side="r" />
      </div>
      <FitText text={text.details ?? ''} max={44} className="dp-wanted-details dp-fell" />
      <FitText text={text.footer ?? ''} max={34} className="dp-wanted-footer dp-fell" />
    </Page>
  );
}

export const wantedPoster: LayoutDef = {
  id: 'wanted-poster',
  name: 'Wanted Poster',
  blurb: 'One big portrait video, like a Ministry notice.',
  frames: [{ id: 'photo', label: 'Photo', hint: 'Portrait videos fit best', aspect: 940 / 820 }],
  textSlots: [
    { id: 'title', label: 'Headline', maxLength: 40, default: 'HAVE YOU SEEN THIS WITCH?' },
    { id: 'caution', label: 'Caution line', maxLength: 50, default: 'APPROACH WITH EXTREME KINDNESS!' },
    { id: 'warning', label: 'Warning line', maxLength: 70, default: 'DO NOT ATTEMPT TO LEAVE WITHOUT A HUG!' },
    {
      id: 'details',
      label: 'Details',
      maxLength: 140,
      multiline: true,
      default: 'Any information leading to the arrest of this witch shall be duly rewarded',
    },
    { id: 'footer', label: 'Small print', maxLength: 80, default: 'Notify immediately by owl the Ministry of Magic' },
  ],
  Component: WantedPosterPage,
};
