import { FitText } from '../blocks/FitText';
import { AdBox, Filler, PageIndex, PointingHand, Story, VerticalText } from '../blocks/Decor';
import { Masthead } from '../blocks/Masthead';
import { Page } from '../blocks/Page';
import { VideoFrame } from '../blocks/VideoFrame';
import type { LayoutDef, PaperProps } from '../types';
import './breakingNews.css';

function BreakingNewsPage({ text, videos, stills }: PaperProps) {
  return (
    <Page className="dp-paper dp-bn">
      <Masthead className="bn-mast" />
      <div className="bn-info">
        <div className="dp-blackbox bn-promo dp-jenna">
          <FitText text={text.promo ?? ''} max={34} className="bn-promo-fit dp-jenna" />
        </div>
        <div className="bn-cell dp-fell">
          <b className="dp-jenna">National Weather</b>
          south · sunny 5c<br />north · rain 3c<br />London · sunny 5c
        </div>
        <div className="bn-cell dp-fell">
          <b className="dp-jenna">Zodiac ★ Aspects</b>
          ☽ Virgo · Luna<br />Aries ascending<br />Monday in Scorpio
        </div>
      </div>

      <div className="bn-frame" />
      <div className="bn-tagrow">
        <PointingHand className="bn-hand" />
        <FitText text={text.tag ?? ''} max={44} className="bn-tag dp-jenna" />
        <FitText text={text.kicker ?? ''} max={50} className="bn-kicker dp-display" />
      </div>

      <FitText text={text.headline ?? ''} max={210} className="bn-headline dp-display" />

      <Story text={text.story ?? ''} size={22} className="bn-story dp-capped" />
      <VideoFrame src={videos.photo} still={stills?.photo} className="bn-photo dp-sepia" />
      <VerticalText className="bn-side">
        <FitText text={text.side ?? ''} max={92} className="dp-vfit" />
      </VerticalText>

      <FitText text={text.callout ?? ''} max={160} className="bn-callout dp-display" />
      <PointingHand className="bn-hand2" />
      <FitText text={text.says ?? ''} max={64} className="bn-says dp-display" />
      <AdBox title={text.ad ?? ''} className="bn-ad" />
      <Filler cols={2} size={14} offset={500} className="bn-filler" />
      <div className="dp-blackbox bn-box dp-jenna">
        <FitText text={text.box ?? ''} max={52} className="bn-box-fit dp-jenna" />
      </div>
      <PageIndex className="bn-index" items={[['opinion', '3'], ['jobs', '5'], ['e.limus', '6'], ['sports', '7'], ['health', '9']]} />
    </Page>
  );
}

export const breakingNews: LayoutDef = {
  id: 'breaking-news',
  name: 'Breaking News',
  blurb: 'Stark black-and-white, one photo, loud headline.',
  frames: [{ id: 'photo', label: 'Main photo', hint: 'Wide videos fit best', aspect: 640 / 500 }],
  textSlots: [
    { id: 'promo', label: 'Competition box', maxLength: 40, default: 'WIN 10,000 GALLEONS OF COFFEE' },
    { id: 'tag', label: 'Tag', maxLength: 14, default: 'EXCLUSIVE' },
    { id: 'kicker', label: 'Kicker', maxLength: 34, default: 'MAYHEM IN THE KITCHEN' },
    { id: 'headline', label: 'Headline', maxLength: 36, default: 'MASS BREAKOUT FROM THE KITCHEN' },
    { id: 'story', label: 'Story', maxLength: 380, multiline: true, default: 'Several hungry family members were seen leaving the dining room at high speed shortly after the roast was served.\nThe Ministry urges calm. Seconds are available to all who remain seated.' },
    { id: 'side', label: 'Side headline', maxLength: 40, default: 'SEVERAL HUNGRY FAMILY MEMBERS ESCAPE' },
    { id: 'callout', label: 'Big callout', maxLength: 16, default: 'BE VIGILANT!' },
    { id: 'says', label: 'Says line', maxLength: 18, default: 'SAYS MOM' },
    { id: 'ad', label: 'Small ad title', maxLength: 16, default: 'READERS OFFERS' },
    { id: 'box', label: 'Black box', maxLength: 22, default: 'DESSERT PAGES 3/5' },
  ],
  Component: BreakingNewsPage,
};
