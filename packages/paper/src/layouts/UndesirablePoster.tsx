import { FitText } from '../blocks/FitText';
import { Page } from '../blocks/Page';
import { PointingHand } from '../blocks/Decor';
import { VideoFrame } from '../blocks/VideoFrame';
import type { LayoutDef, PaperProps } from '../types';
import './undesirablePoster.css';

/** A plain original emblem: a shield with a bold "M" and a small star. Not the real Ministry logo. */
function Emblem() {
  return (
    <svg className="ud-emblem" viewBox="0 0 100 110" aria-hidden>
      <path d="M8 8 H92 V58 C92 84 70 100 50 106 C30 100 8 84 8 58 Z" fill="#1b140c" />
      <path d="M16 16 H84 V58 C84 78 67 91 50 97 C33 91 16 78 16 58 Z" fill="none" stroke="#d8c391" strokeWidth="2.5" />
      <path d="M27 76 V34 H36 L50 56 L64 34 H73 V76 H64 V50 L50 71 L36 50 V76 Z" fill="#d8c391" />
    </svg>
  );
}

/** A made-up squiggle signature. */
function Signature() {
  return (
    <svg className="ud-sig" viewBox="0 0 160 50" aria-hidden>
      <path
        d="M6 36 C14 6 24 4 22 22 C21 36 30 34 36 20 C40 12 44 18 40 30 C46 26 54 12 60 22 C64 30 60 38 70 30 C78 22 86 14 92 26 C96 34 104 30 112 18 C118 10 122 16 118 28 C132 22 146 18 156 8"
        fill="none"
        stroke="#1b140c"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** "No. 1" is drawn like the old notices: a raised, underlined little "o" between the N and the number. */
function numberNode(value: string) {
  const m = /^no\.?\s*(.*)$/i.exec(value.trim());
  if (!m) return <span>{value}</span>;
  return (
    <span>
      N<span className="ud-no-o">o</span> {m[1]}
    </span>
  );
}

function UndesirablePosterPage({ text, videos, stills }: PaperProps) {
  return (
    <Page className="dp-paper ud">
      <div className="ud-rule ud-rule-top" />
      <FitText text={text.headline ?? ''} max={330} min={30} className="ud-headline" />
      <FitText text={text.number ?? ''} node={numberNode(text.number ?? '')} max={200} min={24} className="ud-number dp-display" />
      <VideoFrame src={videos.photo} still={stills?.photo} className="ud-photo dp-sepia" />
      <FitText text={text.name ?? ''} max={240} min={24} className="ud-name" />

      <div className="ud-rule ud-rule-heavy" />
      <div className="ud-rule ud-rule-thin" />
      <FitText text={text.details ?? ''} max={36} min={16} className="ud-details dp-fell" />
      <div className="ud-rule ud-rule-thin ud-rule-below" />

      <div className="ud-footer">
        <div className="ud-org">
          <Emblem />
          <FitText text={text.org ?? ''} max={16} min={5} className="ud-org-name" />
        </div>
        <div className="ud-reward">
          <div className="ud-reward-top">
            <PointingHand className="ud-hand" />
            <FitText text={text.reward ?? ''} max={100} min={12} className="ud-reward-word" />
            <PointingHand className="ud-hand" flip />
          </div>
          <FitText text={text.rewardLine ?? ''} max={56} min={12} className="ud-reward-line" />
        </div>
        <div className="ud-sign">
          <Signature />
          <FitText text={text.signer ?? ''} max={17} min={6} className="ud-signer" />
        </div>
      </div>

      <FitText text={text.smallPrint ?? ''} max={15} min={6} className="ud-smallprint" />
    </Page>
  );
}

export const undesirablePoster: LayoutDef = {
  id: 'undesirable-poster',
  name: 'Undesirable No. 1',
  blurb: 'A huge black headline over one big portrait video, with a reward at the bottom.',
  frames: [{ id: 'photo', label: 'Photo', hint: 'Square-ish videos fit best', aspect: 860 / 780 }],
  textSlots: [
    { id: 'headline', label: 'Big headline', maxLength: 16, default: 'UNDESIRABLE' },
    { id: 'number', label: 'Number line', maxLength: 10, default: 'No. 1' },
    { id: 'name', label: 'Name under the photo', maxLength: 22, default: 'MOM THE WITCH' },
    {
      id: 'details',
      label: 'Warning paragraph',
      maxLength: 200,
      multiline: true,
      default:
        'CONTACT THE MINISTRY OF MAGIC IMMEDIATELY IF YOU HAVE ANY INFORMATION CONCERNING HER WHEREABOUTS. FAILING TO REPORT WILL RESULT IN NO DESSERT.',
    },
    { id: 'org', label: 'Logo caption', maxLength: 24, default: 'MINISTRY OF MAGIC' },
    { id: 'reward', label: 'Reward word', maxLength: 12, default: 'REWARD' },
    { id: 'rewardLine', label: 'Reward line', maxLength: 36, default: '10,000 HUGS ON HER HEAD' },
    { id: 'signer', label: 'Signature caption', maxLength: 40, default: 'DIRECTOR\nMINISTRY POLICE', multiline: true },
    {
      id: 'smallPrint',
      label: 'Tiny print',
      maxLength: 110,
      default: 'PRINTED BY THE MINISTRY PRESS · DIAGON ALLEY · ENGLAND · REG. 120990/001',
    },
  ],
  Component: UndesirablePosterPage,
};
