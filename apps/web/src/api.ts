import { LAYOUTS, validateState, type PaperState } from '@dp/paper';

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
}

/** Mirrors UploadService.MAX_UPLOAD_BYTES on the tablet, so we can refuse before sending. */
export const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024;

export async function getState(): Promise<PaperState> {
  const raw = await fetch('/api/state').then((r) => r.json());
  return validateState(raw, LAYOUTS);
}

export async function putState(state: PaperState): Promise<void> {
  await fetch('/api/state', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(state),
  });
}

export async function getLibrary(): Promise<LibraryVideo[]> {
  return fetch('/api/library').then((r) => r.json());
}

/**
 * Sends one video to the tablet. Resolves when the tablet has received it (it then prepares
 * the video in the background; watch the library for 'ready'). XHR, not fetch, for progress.
 */
export function uploadVideo(file: File, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_UPLOAD_BYTES) {
      reject(new Error('That video is too big. The limit is 1 GB.'));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/videos');
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name));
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

/** Resolves a saved state's frame picks to playable URLs for one layout. */
export function resolveVideos(
  state: PaperState,
  layoutId: string,
  library: LibraryVideo[],
): Record<string, string | undefined> {
  const picks = state.frameVideos[layoutId] ?? {};
  const byId = new Map(library.map((v) => [v.id, v.status === 'ready' ? v.url : undefined]));
  return Object.fromEntries(Object.entries(picks).map(([frame, vid]) => [frame, byId.get(vid)]));
}
