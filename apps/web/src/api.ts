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
