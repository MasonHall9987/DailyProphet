import { describe, expect, it } from 'vitest';
import { LAYOUTS } from '../layouts';
import { defaultState, duplicatePage, isDefaultPage, MAX_PAGES, newPage, resolveText, validateState } from '../state';
import type { PaperState } from '../types';

const layout = LAYOUTS.find((l) => l.id === 'wanted-poster')!;
const page = (over: Record<string, unknown> = {}) => ({ id: 'a', name: 'A', layoutId: layout.id, frames: {}, text: {}, ...over });
const withPages = (pages: unknown[], extra: Record<string, unknown> = {}) => validateState({ pages, ...extra }, LAYOUTS);
/** The given page ids followed by the default page of every template that isn't among them. */
const plusDefaults = (ids: string[]) => [...ids, ...LAYOUTS.map((l) => l.id).filter((id) => !ids.includes(id))];

describe('defaultState', () => {
  it('has one starter page per template, showing the first', () => {
    const s = defaultState(LAYOUTS);
    expect(s.pages.map((p) => p.layoutId)).toEqual(LAYOUTS.map((l) => l.id));
    expect(s.pages.map((p) => p.name)).toEqual(LAYOUTS.map((l) => l.name));
    expect(s.showing.pageId).toBe(s.pages[0]!.id);
    expect(s.rotate.enabled).toBe(false);
    expect(s.rotate.pageIds).toEqual(s.pages.map((p) => p.id));
  });
});

describe('validateState', () => {
  it('returns the default for garbage input', () => {
    expect(validateState(null, LAYOUTS)).toEqual(defaultState(LAYOUTS));
    expect(validateState('nope', LAYOUTS)).toEqual(defaultState(LAYOUTS));
    expect(validateState([], LAYOUTS)).toEqual(defaultState(LAYOUTS));
  });

  it('is stable: validating a valid state changes nothing', () => {
    const s = defaultState(LAYOUTS);
    expect(validateState(JSON.parse(JSON.stringify(s)), LAYOUTS)).toEqual(s);
  });

  it('drops pages with unknown templates, bad ids and duplicates', () => {
    const s = withPages([page(), page({ id: 'b', layoutId: 'gone' }), page({ id: 'bad id!' }), page({ name: 'dup' })]);
    expect(s.pages.map((p) => p.id)).toEqual(plusDefaults(['a']));
  });

  it('drops unknown frames and text slots and trims text to the slot limit', () => {
    const max = layout.textSlots.find((t) => t.id === 'title')!.maxLength;
    const s = withPages([
      page({ frames: { photo: 'a.mp4', bogus: 'b.mp4' }, text: { title: 'x'.repeat(max + 50), bogus: 'x' } }),
    ]);
    expect(s.pages[0]!.frames).toEqual({ photo: 'a.mp4' });
    expect(Object.keys(s.pages[0]!.text)).toEqual(['title']);
    expect(s.pages[0]!.text.title).toHaveLength(max);
  });

  it('names an unnamed page after its template and caps the page count', () => {
    expect(withPages([page({ name: '  ' })]).pages[0]!.name).toBe(layout.name);
    const many = Array.from({ length: MAX_PAGES + 10 }, (_, i) => page({ id: `p${i}` }));
    const capped = withPages(many).pages;
    expect(capped).toHaveLength(MAX_PAGES);
    expect(capped.filter(isDefaultPage).map((p) => p.id)).toEqual(LAYOUTS.map((l) => l.id));
  });

  it('drops saved pages and rotation entries for a removed template', () => {
    const s = withPages([page({ id: 'bl', layoutId: 'blackletter' }), page()], {
      showing: { pageId: 'bl', since: 1 },
      rotate: { enabled: true, minutes: 5, order: 'in-order', pageIds: ['bl', 'a'] },
    });
    expect(s.pages.map((p) => p.id)).toEqual(plusDefaults(['a']));
    expect(s.showing.pageId).toBe('a');
    expect(s.rotate.pageIds).toEqual(['a']);
  });

  it('falls back to the starter pages when none survive', () => {
    expect(withPages([page({ layoutId: 'gone' })]).pages).toEqual(defaultState(LAYOUTS).pages);
  });

  it('moves showing to the first page when its page is gone', () => {
    const s = withPages([page(), page({ id: 'b' })], { showing: { pageId: 'gone', since: 5 } });
    expect(s.showing).toEqual({ pageId: 'a', since: 5 });
    expect(withPages([page(), page({ id: 'b' })], { showing: { pageId: 'b', since: 9 } }).showing).toEqual({ pageId: 'b', since: 9 });
  });

  it('cleans rotate: unknown ids dropped, minutes clamped, order checked', () => {
    const s = withPages([page(), page({ id: 'b' })], {
      rotate: { enabled: true, minutes: 99999, order: 'sideways', pageIds: ['b', 'zzz', 'a', 'b'] },
    });
    expect(s.rotate).toEqual({ enabled: true, minutes: 1440, order: 'in-order', pageIds: ['b', 'a'] });
    expect(withPages([page()], { rotate: { enabled: true, minutes: 0, order: 'shuffle', pageIds: [] } }).rotate).toMatchObject({
      minutes: 0.25,
      order: 'shuffle',
      pageIds: [],
    });
    expect(withPages([page()], { rotate: { minutes: 'soon' } }).rotate.minutes).toBe(10);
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

describe('migration from the one-page-per-template state', () => {
  const old = {
    layoutId: layout.id,
    frameVideos: { [layout.id]: { photo: 'a.mp4', bogus: 'b.mp4' }, 'front-page': {}, gone: { x: 'y' } },
    text: { [layout.id]: { title: 'Hi', bogus: 'x' }, gone: { x: 'y' } },
    sleep: { enabled: true, off: '23:00', on: '06:00' },
  };

  it('makes one page per template with picks or words and shows the live one', () => {
    const s = validateState(old, LAYOUTS);
    expect(s.pages.map((p) => p.id)).toEqual(plusDefaults([layout.id]));
    expect(s.pages[0]).toMatchObject({ id: layout.id, layoutId: layout.id, name: layout.name, frames: { photo: 'a.mp4' } });
    expect(s.pages[0]!.text.title).toBe('Hi');
    expect(s.showing.pageId).toBe(layout.id);
    expect(s.sleep).toEqual({ enabled: true, off: '23:00', on: '06:00' });
  });

  it('keeps every template that had content, plus the live one even if empty', () => {
    const s = validateState({ layoutId: 'front-page', frameVideos: { [layout.id]: { photo: 'a.mp4' } } }, LAYOUTS);
    expect(s.pages.map((p) => p.id)).toEqual(plusDefaults(['front-page', layout.id]));
    expect(s.showing.pageId).toBe('front-page');
  });

  it('falls back to the first template when the old id is unknown', () => {
    expect(validateState({ layoutId: 'gone' }, LAYOUTS).showing.pageId).toBe(LAYOUTS[0]!.id);
  });

  it('drops the removed Blackletter template without a crash', () => {
    const s = validateState({ layoutId: 'blackletter', frameVideos: { blackletter: { photo: 'a.mp4' } }, text: { blackletter: { headline: 'x' } } }, LAYOUTS);
    expect(s.pages.map((p) => p.layoutId)).toEqual(plusDefaults([LAYOUTS[0]!.id]));
    expect(s.showing.pageId).toBe(LAYOUTS[0]!.id);
  });
});

describe('default pages', () => {
  it('puts back a deleted default page, keeping the rest in order', () => {
    const s = defaultState(LAYOUTS);
    const without = { ...s, pages: s.pages.filter((p) => p.id !== layout.id) };
    const back = validateState(JSON.parse(JSON.stringify(without)), LAYOUTS);
    expect(back.pages.map((p) => p.id)).toEqual([...without.pages.map((p) => p.id), layout.id]);
    expect(isDefaultPage(back.pages.at(-1)!)).toBe(true);
    expect(isDefaultPage(newPage(layout))).toBe(false);
  });
});

describe('page helpers', () => {
  it('newPage starts empty with the template words; duplicatePage copies without sharing', () => {
    const p = newPage(layout);
    expect(p.frames).toEqual({});
    expect(p.text.title).toBe(layout.textSlots.find((t) => t.id === 'title')!.default);
    const d = duplicatePage({ ...p, frames: { photo: 'a.mp4' } });
    expect(d.id).not.toBe(p.id);
    expect(d.name).toBe(`${layout.name} copy`);
    d.frames.photo = 'z';
    const s: PaperState = withPages([d]);
    expect(s.pages[0]!.frames.photo).toBe('z');
  });
});

describe('resolveText', () => {
  it('uses saved text and falls back to defaults', () => {
    const text = resolveText(layout, { ...page(), text: { title: 'Custom' } });
    expect(text.title).toBe('Custom');
    expect(text.caution).toBe(layout.textSlots.find((t) => t.id === 'caution')!.default);
  });
});
