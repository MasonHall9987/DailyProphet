import type { ComponentType } from 'react';

/** Design size every layout is drawn at (portrait tablet); scaled with CSS to fit. */
export const PAGE_WIDTH = 1200;
export const PAGE_HEIGHT = 1920;

export interface FrameSlot {
  id: string;
  label: string;
  /** Short hint shown in the editor, e.g. "Portrait works best". */
  hint?: string;
}

export interface TextSlot {
  id: string;
  label: string;
  maxLength: number;
  multiline?: boolean;
  default: string;
}

/** What a layout component receives. */
export interface PaperProps {
  text: Record<string, string>;
  /** frameId -> playable video URL (undefined = empty frame). */
  videos: Record<string, string | undefined>;
}

export interface LayoutDef {
  id: string;
  name: string;
  blurb: string;
  frames: FrameSlot[];
  textSlots: TextSlot[];
  Component: ComponentType<PaperProps>;
}

export interface SleepSchedule {
  enabled: boolean;
  /** "HH:MM" 24h, screen goes off. */
  off: string;
  /** "HH:MM" 24h, screen comes on. */
  on: string;
}

export interface PaperState {
  layoutId: string;
  /** layoutId -> frameId -> videoId, so switching layouts keeps each one's picks. */
  frameVideos: Record<string, Record<string, string>>;
  /** layoutId -> slotId -> text. */
  text: Record<string, Record<string, string>>;
  sleep: SleepSchedule;
}
