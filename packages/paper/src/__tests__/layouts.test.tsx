import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LAYOUTS } from '../layouts';
import { defaultState, resolveText } from '../state';

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  },
);

describe.each(LAYOUTS)('layout $id', (layout) => {
  it('has unique slot ids and sane defaults', () => {
    const ids = [...layout.frames.map((f) => f.id), ...layout.textSlots.map((t) => t.id)];
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of layout.textSlots) expect(t.default.length).toBeLessThanOrEqual(t.maxLength);
  });

  it('renders with empty frames and shows a placeholder', () => {
    const state = defaultState(LAYOUTS);
    const { container } = render(<layout.Component text={resolveText(layout, state)} videos={{}} />);
    expect(container.querySelectorAll('.dp-frame-empty')).toHaveLength(layout.frames.length);
    expect(container.querySelector('video')).toBeNull();
  });

  it('renders a looping muted video when a frame has one', () => {
    const state = defaultState(LAYOUTS);
    const videos = Object.fromEntries(layout.frames.map((f) => [f.id, `/media/${f.id}.mp4`]));
    const { container } = render(<layout.Component text={resolveText(layout, state)} videos={videos} />);
    const vids = container.querySelectorAll('video');
    expect(vids).toHaveLength(layout.frames.length);
    vids.forEach((v) => {
      expect(v.loop).toBe(true);
      expect(v.muted).toBe(true);
    });
  });
});
