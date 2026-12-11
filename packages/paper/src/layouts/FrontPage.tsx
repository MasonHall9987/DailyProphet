import { FitText } from '../blocks/FitText';
import { Filler, PageIndex, PointingHand, Story, VerticalText } from '../blocks/Decor';
import { Masthead } from '../blocks/Masthead';
import { Page } from '../blocks/Page';
import { VideoFrame } from '../blocks/VideoFrame';
import type { LayoutDef, PaperProps } from '../types';
import './frontPage.css';

function FrontPagePage({ text, videos, stills }: PaperProps) {
  return (
    <Page className="dp-paper dp-front">
      <Masthead className="fp-mast" />
      <div className="fp-info">
        <div className="fp-info-box dp-jenna">
          <FitText text={text.promo ?? ''} max={34} className="fp-promo dp-jenna" />
        </div>
        <div className="fp-info-cell dp-fell">
          <b className="dp-jenna">National Weather</b>
          south · sunny 5c<br />north · rain 3c<br />London · sunny 5c
        </div>
        <div className="fp-info-cell dp-fell">
          <b className="dp-jenna">Zodiac ★ Aspects</b>
          ☽ Virgo · Luna<br />Aries ascending<br />Monday in Scorpio
        </div>
        <div className="fp-info-cell dp-fell">
          <b className="dp-jenna">{text.edition}</b>
          Letters to the Editor go by owl to Diagon Alley, London
        </div>
      </div>

      <div className="fp-frame" />
      <PointingHand className="fp-hand-top" />
      <FitText text={text.tag ?? ''} max={46} className="fp-tag dp-jenna" />
      <Filler cols={2} size={14} className="fp-top-filler" />

      <FitText text={text.headline ?? ''} max={170} className="fp-headline dp-display" />

      <VerticalText className="fp-side">
        <FitText text={text.side ?? ''} max={96} className="fp-side-fit" />
      </VerticalText>
      <Story text={text.story ?? ''} size={23} className="fp-story dp-capped" />
      <VideoFrame src={videos.photo} still={stills?.photo} className="fp-photo dp-sepia" />

      <FitText text={text.lower ?? ''} max={110} className="fp-lower dp-display" />
      <Filler cols={2} size={14} offset={300} className="fp-lower-filler" />
      <PointingHand className="fp-hand-low" />
      <Filler cols={3} size={14} offset={600} className="fp-mid-filler" />

      <div className="fp-sub fp-sub1">
        <FitText text={text.sub1 ?? ''} max={74} className="fp-sub-head dp-display" />
        <Filler cols={2} size={14} offset={120} className="fp-sub-filler" />
      </div>
      <div className="fp-sub fp-sub2">
        <FitText text={text.sub2 ?? ''} max={74} className="fp-sub-head dp-display" />
        <Filler cols={2} size={14} offset={900} className="fp-sub-filler" />
      </div>
      <div className="fp-sub fp-sub3">
        <div className="fp-special dp-jenna">SPECIAL REPORT</div>
        <FitText text={text.sub3 ?? ''} max={60} className="fp-sub-head fp-sub3-head dp-fell" />
        <Filler cols={2} size={14} offset={1400} className="fp-sub-filler" />
      </div>

      <PageIndex className="fp-index" items={[['e.limus', '4'], ['jobs', '7'], ['heath', '8'], ['ministry affairs', '10'], ['sports', '12']]} />
    </Page>
  );
}

export const frontPage: LayoutDef = {
  id: 'front-page',
  name: 'Front Page',
  blurb: 'A big exclusive with one wide photo.',
  frames: [{ id: 'photo', label: 'Main photo', hint: 'Wide videos fit best', aspect: 650 / 440 }],
  textSlots: [
    { id: 'promo', label: 'Competition box', maxLength: 50, default: 'WIN A NIGHT IN TRANSILVANIA' },
    { id: 'edition', label: 'Edition line', maxLength: 24, default: 'FIRST EDITION' },
    { id: 'tag', label: 'Tag', maxLength: 16, default: 'EXCLUSIVE' },
    { id: 'headline', label: 'Headline', maxLength: 40, default: 'THE WITCH WHO DOES IT ALL?' },
    { id: 'side', label: 'Side headline', maxLength: 34, default: 'SOURCES CLOSE TO THE FAMILY SAY' },
    { id: 'story', label: 'Story', maxLength: 400, multiline: true, default: 'Reports are flooding in from all over the household that one witch has been seen cooking, cleaning, and winning arguments, sometimes all at once.\nNeighbours describe her only as "frankly magnificent". The Ministry has declined to comment, citing fears of an overwhelming surplus of hugs.' },
    { id: 'lower', label: 'Lower headline', maxLength: 24, default: 'AND LOVES IT!' },
    { id: 'sub1', label: 'Story 1 headline', maxLength: 36, default: 'FAMILY DINNER SCANDAL' },
    { id: 'sub2', label: 'Story 2 headline', maxLength: 36, default: "DOG DEMANDS MORE TREATS" },
    { id: 'sub3', label: 'Special report', maxLength: 46, default: 'Laundry Day Chaos: Who Took My Sock?' },
  ],
  Component: FrontPagePage,
};
