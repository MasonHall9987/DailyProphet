import { FitText } from '../blocks/FitText';
import { Filler, PageIndex, PointingHand, Story } from '../blocks/Decor';
import { Masthead } from '../blocks/Masthead';
import { Page } from '../blocks/Page';
import { VideoFrame } from '../blocks/VideoFrame';
import type { LayoutDef, PaperProps } from '../types';
import './featureStory.css';

function FeatureStoryPage({ text, videos, stills }: PaperProps) {
  return (
    <Page className="dp-paper dp-feature">
      <Masthead className="ft-mast" tagline="BRINGING YOU WIZARDING NEWS SINCE 1883" />
      <div className="ft-info">
        <div className="dp-blackbox ft-promo dp-jenna">
          <FitText text={text.promo ?? ''} max={44} className="ft-promo-fit dp-jenna" />
        </div>
        <div className="ft-cell dp-fell">
          <b className="dp-jenna">Regulars</b>
          Wednesday&rsquo;s Magizoology Column<br />Quidditch Talk · Classified Ads<br />Witch Weekly: how to vanish pimples
        </div>
        <div className="ft-cell dp-fell">
          <b className="dp-jenna">Experts Section</b>
          Medical Queries · Emotional Dilemmas<br />Legal Problems<br />Everyday Magical Problems
        </div>
      </div>

      <div className="ft-frame" />
      <FitText text={text.headline ?? ''} max={190} className="ft-headline dp-display" />
      <div className="ft-byline dp-jenna">{text.byline}</div>
      <FitText text={text.banner ?? ''} max={50} className="ft-banner dp-blackbox dp-jenna" />

      <Story text={text.story ?? ''} size={22} className="ft-story dp-capped" />
      <Filler cols={1} size={15} offset={1100} className="ft-left-filler" />
      <VideoFrame src={videos.photo} still={stills?.photo} className="ft-photo dp-sepia" />
      <Filler cols={1} size={15} offset={400} className="ft-right" />

      <FitText text={text.feature ?? ''} max={140} className="ft-feature dp-display" />
      <PointingHand className="ft-hand" />
      <Filler cols={2} size={14} offset={900} className="ft-feature-filler" />

      <FitText text={text.adTitle ?? ''} max={60} className="ft-adtitle dp-jenna" />
      <VideoFrame src={videos.ad} still={stills?.ad} className="ft-ad dp-sepia" />
      <div className="ft-adtext dp-fell">{text.adText}</div>
      <PageIndex className="ft-index" items={[['regulars', '4'], ['experts', '6'], ['quidditch', '9'], ['classifieds', '12']]} />
    </Page>
  );
}

export const featureStory: LayoutDef = {
  id: 'feature-story',
  name: 'Feature Story',
  blurb: 'A big name headline, a tall photo and a small "for sale" picture.',
  frames: [
    { id: 'photo', label: 'Main photo', hint: 'Tall videos fit best', aspect: 450 / 690 },
    { id: 'ad', label: 'Small picture', hint: 'The "for sale" box', aspect: 334 / 126 },
  ],
  textSlots: [
    { id: 'promo', label: 'Exclusive box', maxLength: 40, default: 'EXCLUSIVE: FREE HUGS INSIDE' },
    { id: 'headline', label: 'Name headline', maxLength: 22, default: 'MOM, THE LEGEND' },
    { id: 'byline', label: 'Byline', maxLength: 36, default: 'ARTICLE WRITTEN BY YOUR FAMILY' },
    { id: 'banner', label: 'Banner', maxLength: 32, default: 'TWENTY YEARS TO THE DAY' },
    { id: 'story', label: 'Story', maxLength: 640, multiline: true, default: 'It has been many years since a quiet witch first took charge of the household, and not one day has passed without her magic being felt.\nShe has mended broken toys, cooked countless dinners and kept a family together with nothing but patience, good humour and a sturdy wand.\nNeighbours say nobody has ever left her kitchen hungry.' },
    { id: 'feature', label: 'Feature headline', maxLength: 30, default: 'NEW FAMILY DINNER RECIPE' },
    { id: 'adTitle', label: 'Small ad title', maxLength: 16, default: 'FOR SALE' },
    { id: 'adText', label: 'Small ad text', maxLength: 110, default: 'Magical family car. Lightly used, recently serviced and runs on love. Enquire within.' },
  ],
  Component: FeatureStoryPage,
};
