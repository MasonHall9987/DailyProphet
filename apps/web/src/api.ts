import { LAYOUTS, validateState, type PaperState, type SavedPage } from '@dp/paper';

export type VideoStatus = 'processing' | 'ready' | 'failed';

export interface LibraryVideo {
  id: string;
  name: string;
  preset: boolean;
  status: VideoStatus;
  /** Present once the video is ready. */
  url?: string;
  thumb?: string;
  /** Present when status is 'failed': a reason fit to show Mom. */
  error?: string;
  /** Template (layout) ids this video is for; empty means every template. */
  templates: string[];
}

/** True when a video belongs in this template's picker (untagged videos belong everywhere). */
export function videoFits(video: LibraryVideo, layoutId: string): boolean {
  return video.templates.length === 0 || video.templates.includes(layoutId);
}

/** Mirrors UploadService.MAX_UPLOAD_BYTES on the tablet, so we can refuse before sending. */
export const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024;

export async function getState(): Promise<PaperState> {
  const raw = await fetch('/api/state').then((r) => r.json());
  return validateState(raw, LAYOUTS);
}

export async function putState(state: PaperState): Promise<void> {
  const res = await fetch('/api/state', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(state),
  });
  if (!res.ok) throw new Error(`The tablet didn't take that (${res.status}).`);
}

export async function getLibrary(): Promise<LibraryVideo[]> {
  const items: Array<Omit<LibraryVideo, 'templates'> & { templates?: string[] }> = await fetch('/api/library').then((r) => r.json());
  return items.map((v) => ({ ...v, templates: Array.isArray(v.templates) ? v.templates : [] }));
}

/**
 * Sends one video to the tablet. Resolves when the tablet has received it (it then prepares
 * the video in the background; watch the library for 'ready'). XHR, not fetch, for progress.
 */
export function uploadVideo(file: File, templates: string[], onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_UPLOAD_BYTES) {
      reject(new Error('That video is too big. The limit is 1 GB.'));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/videos');
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name));
    if (templates.length > 0) xhr.setRequestHeader('X-Templates', templates.join(','));
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status === 202 ? resolve() : reject(new Error(xhr.responseText || `Upload failed (${xhr.status})`));
    xhr.onerror = () => reject(new Error('Lost the connection to the tablet. Check the Wi-Fi and try again.'));
    xhr.send(file);
  });
}

export async function deleteVideo(id: string): Promise<void> {
  const res = await fetch(`/api/videos/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw new Error(await res.text());
}

/** Changes an upload's templates and/or name. */
export async function patchVideo(id: string, change: { templates?: string[]; name?: string }): Promise<void> {
  const res = await fetch(`/api/videos/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(change),
  });
  if (!res.ok) throw new Error(await res.text());
}

// ---- "Make a moving photo" (tablet routes under /api/magic; the mock mirrors them) ----

/** What the tablet knows about moving photos: whether they're switched on, and the monthly allowance. */
export interface MagicBudget {
  /** False when the tablet has no fal.ai key set: the feature is hidden. */
  available: boolean;
  /** "2026-12": the month the spending below counts. */
  month: string;
  capCents: number;
  spentCents: number;
  leftCents: number;
  /** Price of a clip in cents, by length in seconds: { "5": 50, "10": 100 }. */
  prices: Record<string, number>;
  /** What one go at writing a page's words costs, in cents (Claude is cheap, but it is counted). */
  wordsCents: number;
}

export type MagicErrorCode =
  | 'tablet' // couldn't reach the tablet at all
  | 'no-keys'
  | 'over-budget'
  | 'offline' // the tablet has no internet
  | 'refused' // the service turned the picture or idea down
  | 'timeout'
  | 'bad-photo'
  | 'failed';

/** Plain words for Mom for every way a moving photo can fail. */
export const MAGIC_ERROR_TEXT: Record<MagicErrorCode, string> = {
  tablet: "Can't reach the tablet. Check the Wi-Fi and try again.",
  'no-keys': "Moving photos aren't switched on for this tablet yet.",
  'over-budget': "You've used this month's allowance for moving photos. It starts fresh on the 1st.",
  offline: "The tablet can't reach the internet right now. Check its Wi-Fi, then try again.",
  refused: 'The picture or the idea was turned down by the service. Try a different picture or wording.',
  timeout: 'That took too long, so it was stopped. Please try again.',
  'bad-photo': "That picture couldn't be read. Try a different one.",
  failed: 'Something went wrong making that. It did not count against your allowance. Please try again.',
};

export class MagicError extends Error {
  readonly code: MagicErrorCode;
  constructor(code: MagicErrorCode) {
    super(MAGIC_ERROR_TEXT[code]);
    this.code = code;
  }
}

const isCode = (c: unknown): c is MagicErrorCode => typeof c === 'string' && c in MAGIC_ERROR_TEXT;

async function magicFetch(url: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new MagicError('tablet');
  }
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  throw new MagicError(isCode(body?.error) ? body.error : 'failed');
}

export async function getMagicBudget(): Promise<MagicBudget> {
  return (await magicFetch('/api/magic/budget')).json();
}

/** Sends the (already cropped) picture; the tablet tidies it for the model. */
export async function uploadMagicPhoto(photo: Blob, aspect: number): Promise<{ photoId: string; url: string }> {
  const res = await magicFetch('/api/magic/photo', {
    method: 'POST',
    headers: { 'content-type': photo.type || 'image/jpeg', 'X-Aspect': String(aspect) },
    body: photo,
  });
  return res.json();
}

/**
 * Three short ideas from the writer (Claude, via fal.ai), looking at the picture(s). kind 'motion' is what could happen in
 * one picture; 'page' is what a whole newspaper page could be about.
 */
export async function getMagicIdeas(photoIds: string[], kind: 'motion' | 'page', layoutName?: string): Promise<string[]> {
  const res = await magicFetch('/api/magic/ideas', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ photoIds, kind, ...(layoutName ? { layoutName } : {}) }),
  });
  return ((await res.json()) as { ideas: string[] }).ideas;
}

/** One text slot of a template, as Claude needs to know it. */
export interface MagicSlot {
  id: string;
  label: string;
  maxLength: number;
  multiline: boolean;
  /** The template's own words for this slot: shows the style, case and length to aim for. */
  example: string;
}

/**
 * Claude writes the words for (some of) a page's slots. `current` is the page's words as they are now;
 * with `change`, Claude applies Mom's change to them instead of writing something new.
 */
export async function writeMagicWords(req: {
  idea: string;
  layoutName: string;
  slots: MagicSlot[];
  current?: Record<string, string>;
  change?: string;
}): Promise<{ text: Record<string, string>; budget: MagicBudget }> {
  const res = await magicFetch('/api/magic/words', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(req),
  });
  return res.json();
}

/**
 * The video prompt for one picture, for Mom to read before anything is made: written from her wish, or
 * (with `current` and `change`) that prompt changed the way she asked. About a cent.
 */
export async function writeMagicScene(req: {
  photoId: string;
  wish: string;
  frameLabel?: string;
  current?: string;
  change?: string;
}): Promise<{ prompt: string; budget: MagicBudget }> {
  const res = await magicFetch('/api/magic/scene', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(req),
  });
  return res.json();
}

/** One picture to bring to life: its own length, wish and (approved) prompt. */
export interface MagicClipRequest {
  photoId: string;
  frameLabel?: string;
  seconds: number;
  wish: string;
  /** The prompt Mom saw and approved; without one, the tablet asks Claude just before sending. */
  prompt?: string;
}

export interface MagicJob {
  id: string;
  photoId: string;
  wish: string;
  seconds: number;
  status: 'making' | 'done' | 'failed';
  /** The library video, once status is 'done'. */
  videoId?: string;
  errorCode?: MagicErrorCode;
  createdAt: number;
}

/**
 * Starts one loop per clip, all at once or not at all: the tablet checks the month's allowance for
 * the whole lot first, then charges the estimate straight away. jobIds are in clip order.
 */
export async function startMagicVideos(req: {
  templates: string[];
  clips: MagicClipRequest[];
}): Promise<{ jobIds: string[]; budget: MagicBudget }> {
  const res = await magicFetch('/api/magic/videos', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(req),
  });
  return res.json();
}

export async function getMagicJobs(): Promise<MagicJob[]> {
  return (await magicFetch('/api/magic/jobs')).json();
}

/** Resolves a saved page's frame picks to playable URLs. */
export function resolveVideos(page: SavedPage, library: LibraryVideo[]): Record<string, string | undefined> {
  const byId = new Map(library.map((v) => [v.id, v.status === 'ready' ? v.url : undefined]));
  return Object.fromEntries(Object.entries(page.frames).map(([frame, vid]) => [frame, byId.get(vid)]));
}

/** The state with a deleted video taken out of every page. */
export function withoutVideo(state: PaperState, videoId: string): PaperState {
  return {
    ...state,
    pages: state.pages.map((p) => ({
      ...p,
      frames: Object.fromEntries(Object.entries(p.frames).filter(([, id]) => id !== videoId)),
    })),
  };
}
