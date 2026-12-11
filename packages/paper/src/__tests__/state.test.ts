import { describe, expect, it } from 'vitest';
import { LAYOUTS } from '../layouts';
import { defaultState, resolveText, validateState } from '../state';

const layout = LAYOUTS.find((l) => l.id === 'wanted-poster')!;

describe('validateState', () => {
  it('returns the default for garbage input', () => {
    expect(validateState(null, LAYOUTS)).toEqual(defaultState(LAYOUTS));
    expect(validateState('nope', LAYOUTS)).toEqual(defaultState(LAYOUTS));
    expect(validateState([], LAYOUTS)).toEqual(defaultState(LAYOUTS));
  });

  it('falls back to the first layout when the id is unknown', () => {
    expect(validateState({ layoutId: 'gone' }, LAYOUTS).layoutId).toBe(LAYOUTS[0]!.id);
  });

  it('drops unknown layouts, frames and text slots', () => {
    const s = validateState(
      {
        layoutId: layout.id,
        frameVideos: { [layout.id]: { photo: 'a.mp4', bogus: 'b.mp4' }, gone: { x: 'y' } },
        text: { [layout.id]: { title: 'Hi', bogus: 'x' }, gone: { x: 'y' } },
      },
      LAYOUTS,
    );
    expect(s.frameVideos).toEqual({ [layout.id]: { photo: 'a.mp4' } });
    expect(s.text).toEqual({ [layout.id]: { title: 'Hi' } });
  });

  it('trims text to the slot limit', () => {
    const max = layout.textSlots.find((t) => t.id === 'title')!.maxLength;
    const s = validateState({ text: { [layout.id]: { title: 'x'.repeat(max + 50) } } }, LAYOUTS);
    expect(s.text[layout.id]!.title).toHaveLength(max);
  });

  it('keeps valid sleep times and repairs bad ones', () => {
    expect(validateState({ sleep: { enabled: true, off: '23:15', on: '06:45' } }, LAYOUTS).sleep).toEqual({
      enabled: true,
      off: '23:15',
      on: '06:45',
    });
    expect(validateState({ sleep: { enabled: true, off: '25:00', on: 'soon' } }, LAYOUTS).sleep).toEqual({
      enabled: true,
      off: '22:30',
      on: '07:00',
    });
  });
});

describe('resolveText', () => {
  it('uses saved text and falls back to defaults', () => {
    const state = validateState({ text: { [layout.id]: { title: 'Custom' } } }, LAYOUTS);
    const text = resolveText(layout, state);
    expect(text.title).toBe('Custom');
    expect(text.caution).toBe(layout.textSlots.find((t) => t.id === 'caution')!.default);
  });
});
