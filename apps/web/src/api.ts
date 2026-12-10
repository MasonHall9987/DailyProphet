import { LAYOUTS, validateState, type PaperState } from '@dp/paper';

export interface LibraryVideo {
  id: string;
  name: string;
  url: string;
  preset: boolean;
}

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

/** Resolves a saved state's frame picks to playable URLs for one layout. */
export function resolveVideos(
  state: PaperState,
  layoutId: string,
  library: LibraryVideo[],
): Record<string, string | undefined> {
  const picks = state.frameVideos[layoutId] ?? {};
  const byId = new Map(library.map((v) => [v.id, v.url]));
  return Object.fromEntries(Object.entries(picks).map(([frame, vid]) => [frame, byId.get(vid)]));
}
