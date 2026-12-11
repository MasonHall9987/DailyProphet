import type { ComponentType } from 'react';

/** Design size every layout is drawn at (portrait tablet); scaled with CSS to fit. */
export const PAGE_WIDTH = 1200;
export const PAGE_HEIGHT = 1920;

export interface FrameSlot {
  id: string;
  label: string;
  /** Short hint shown in the editor, e.g. "Portrait works best". */
  hint?: string;
  /** The frame's width divided by its height on the page, so tools can crop pictures to fit. */
  aspect?: number;
}

export interface TextSlot {
  id: string;
  label: string;
  maxLength: number;
  multiline?: boolean;
  default: string;
}

/** A still picture standing in a frame (control page only): one being made into a moving picture, or about to be. */
export interface FrameStill {
  /** Image URL, shown when the frame has no video yet. */
  src?: string | undefined;
  /** Show the waving wand: a moving picture for this frame is being made. */
  making?: boolean | undefined;
}

/** What a layout component receives. */
export interface PaperProps {
  text: Record<string, string>;
  /** frameId -> playable video URL (undefined = empty frame). */
  videos: Record<string, string | undefined>;
  /** frameId -> still picture / "being made" state. Never set on the tablet display. */
  stills?: Record<string, FrameStill | undefined>;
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

/** One saved page: a template plus its video picks and its words. */
export interface SavedPage {
  id: string;
  name: string;
  layoutId: string;
  /** frameId -> videoId. */
  frames: Record<string, string>;
  /** slotId -> text. */
  text: Record<string, string>;
}

export type RotateOrder = 'in-order' | 'shuffle';

export interface RotateSettings {
  enabled: boolean;
  /** Least time each page stays, in minutes: 0.25 (15 s) to 1440, in quarter minutes. */
  minutes: number;
  order: RotateOrder;
  /** Which pages rotate, in this order (the order matters for "in order"). */
  pageIds: string[];
}

export interface PaperState {
  pages: SavedPage[];
  /** The page on screen at `since` (epoch ms); in-order rotation counts from this anchor. */
  showing: { pageId: string; since: number };
  rotate: RotateSettings;
  sleep: SleepSchedule;
}
