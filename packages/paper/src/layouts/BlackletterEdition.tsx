import { FitText } from '../blocks/FitText';
import { AdBox, CurvedText, Filler, Story } from '../blocks/Decor';
import { Masthead } from '../blocks/Masthead';
import { Page } from '../blocks/Page';
import { VideoFrame } from '../blocks/VideoFrame';
import type { LayoutDef, PaperProps } from '../types';
import { VerticalText } from '../blocks/Decor';
import './blackletter.css';

const CURVE = 'M 40 60 C 320 80 640 150 1160 200';

function BlackletterPage({ text, videos }: PaperProps) {
  const curve = text.curve ?? '';
  // Longer sub-headlines get a smaller size so they stay on the curve instead of squashing.
  const curveSize = Math.max(52, Math.min(84, Math.round(2200 / Math.max(curve.length, 1))));
  return (
    <Page className="dp-paper dp-bl">
      <Masthead variant="blackletter" className="bl-mast" />
      <div className="bl-date dp-fell">{text.date}</div>
      <div className="bl-issue dp-fell">{text.issue}</div>

      <FitText text={text.headline ?? ''} max={190} className="bl-headline dp-black" />

      <Story text={text.story ?? ''} size={22} className="bl-story dp-capped" />
      <VideoFrame src={videos.photo} className="bl-photo dp-sepia" />
      <Filler cols={1} size={14} offset={300} className="bl-right" />
      <VerticalText className="bl-side dp-black">
        <FitText text={text.side ?? ''} max={110} className="dp-vfit" />
      </VerticalText>

      <CurvedText className="bl-curve" text={curve} path={CURVE} length={Math.min(1100, Math.max(300, curve.length * curveSize * 0.45))} size={curveSize} viewBox="0 0 1200 270" />

      <FitText text={text.second ?? ''} max={100} className="bl-second dp-black" />
      <AdBox title="RENT-A-WAND" text="Temporary wands for the wizard in need. Just shout 'Rentawand' into your floo grate." className="bl-ad1" />
      <AdBox title="BLOTTS BOOKS" text="Every wizarding text, for gold. Diagon Alley." className="bl-ad2" />
      <Story text={text.story2 ?? ''} size={21} cols={2} className="bl-story2" />
      <VideoFrame src={videos.small} className="bl-small dp-sepia" />
      <AdBox title={text.ad ?? ''} text={text.adText ?? ''} className="bl-ad3" />
    </Page>
  );
}

export const blackletterEdition: LayoutDef = {
  id: 'blackletter',
  name: 'Blackletter Edition',
  blurb: 'Old-fashioned lettering, a centre photo and a second small picture.',
  frames: [
    { id: 'photo', label: 'Centre photo', hint: 'Square-ish videos fit best' },
    { id: 'small', label: 'Small picture', hint: 'Bottom right, wide' },
  ],
  textSlots: [
    { id: 'date', label: 'Date', maxLength: 24, default: '25 December' },
    { id: 'issue', label: 'Issue number', maxLength: 22, default: 'Issue: 4061987' },
    { id: 'headline', label: 'Headline', maxLength: 28, default: 'Mom still at Large' },
    { id: 'story', label: 'Story', maxLength: 480, multiline: true, default: 'Mom, possibly the most beloved witch ever to run a household, is still eluding capture, the family confirmed today. "We are doing all we can to catch her for a hug", said Dad.\nShe is believed to be in the kitchen, or the garden, or somewhere she should not be working on a holiday.' },
    { id: 'side', label: 'Side headline', maxLength: 26, default: 'Family met Mom' },
    { id: 'curve', label: 'Curved sub-headline', maxLength: 32, default: 'Dinner escapee still missing' },
    { id: 'second', label: 'Second headline', maxLength: 46, default: 'Family Member Scoops Grand Prize' },
    { id: 'story2', label: 'Second story', maxLength: 460, multiline: true, default: 'Arthur Weasley has won the annual Daily Prophet Grand Prize Galleon Draw. A delighted Mr. Weasley told the paper, "We will be spending the gold on a summer holiday in Egypt".\nThe family will spend a month abroad before the new school year.' },
    { id: 'ad', label: 'Small ad title', maxLength: 18, default: 'CAULDRON REPAIR' },
    { id: 'adText', label: 'Small ad text', maxLength: 90, default: 'Our staff of highly trained goblins will repair ANY cauldron. Floo us today.' },
  ],
  Component: BlackletterPage,
};
