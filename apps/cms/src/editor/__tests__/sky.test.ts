// Skýið's timing (docs/design/editor-craft.md section 2): what the cloud shows for the real
// autosave state. A save under 300 ms never shows saving; saving, once shown, lasts at least
// 500 ms; saved never appears before the real saved, and only while the real state is saved; a
// problem shows at once and stays while it lasts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVING_DELAY_MS, SAVING_MIN_MS, SkyTimeline, type SkyState } from '../form/sky';

let sky: SkyTimeline;
let seen: SkyState[];
beforeEach(() => {
  vi.useFakeTimers();
  sky = new SkyTimeline();
  seen = [];
  sky.subscribe(() => {
    const now = sky.getSnapshot().sky;
    if (seen.at(-1) !== now) seen.push(now);
  });
});
afterEach(() => {
  sky.dispose();
  vi.useRealTimers();
});

const shown = () => sky.getSnapshot().sky;
const label = () => sky.getSnapshot().label;
const wait = (ms: number) => vi.advanceTimersByTime(ms);

describe('Skýið', () => {
  it('rests with nothing pending, and shows an edit waiting for the debounce as pending, without its label', () => {
    expect(shown()).toBe('rest');
    sky.update('idle', true);
    expect(shown()).toBe('pending');
    expect(label()).toBe(false);
    sky.update('idle', false);
    expect(shown()).toBe('rest');
  });

  it('a save under 300 ms never shows saving: pending goes straight to saved', () => {
    sky.update('idle', true);
    sky.update('saving', true);
    expect(shown()).toBe('pending');
    wait(SAVING_DELAY_MS - 1);
    expect(shown()).toBe('pending');
    sky.update('saved', false);
    expect(shown()).toBe('saved');
    wait(SAVING_DELAY_MS);
    expect(seen).toEqual(['pending', 'saved']);
  });

  it('a save that lasts shows saving after 300 ms, with its label', () => {
    sky.update('saving', true);
    wait(SAVING_DELAY_MS);
    expect(shown()).toBe('saving');
    expect(label()).toBe(true);
  });

  it('saving, once shown, lasts at least 500 ms; saved comes only after that', () => {
    sky.update('saving', true);
    wait(SAVING_DELAY_MS);
    expect(shown()).toBe('saving');
    wait(100);
    sky.update('saved', false);
    expect(shown()).toBe('saving');
    wait(SAVING_MIN_MS - 100 - 1);
    expect(shown()).toBe('saving');
    wait(1);
    expect(shown()).toBe('saved');
  });

  it('a save that lasts past the minimum shows saved as soon as it lands', () => {
    sky.update('saving', true);
    wait(SAVING_DELAY_MS + SAVING_MIN_MS + 200);
    expect(shown()).toBe('saving');
    sky.update('saved', false);
    expect(shown()).toBe('saved');
  });

  it('saved never appears before the real saved', () => {
    sky.update('idle', true);
    sky.update('saving', true);
    wait(10_000);
    expect(shown()).toBe('saving');
    expect(seen).not.toContain('saved');
    sky.update('saved', false);
    expect(shown()).toBe('saved');
  });

  it('saved is not shown when the real state has moved on by the end of the minimum', () => {
    sky.update('saving', true);
    wait(SAVING_DELAY_MS);
    sky.update('saved', false);
    // The editor types again before saving's minimum is over: the real state is no longer saved.
    sky.update('idle', true);
    wait(SAVING_MIN_MS);
    expect(shown()).toBe('pending');
    expect(seen).toEqual(['pending', 'saving', 'pending']);
  });

  it('a save that starts again during the minimum keeps showing saving', () => {
    sky.update('saving', true);
    wait(SAVING_DELAY_MS);
    sky.update('idle', true);
    sky.update('saving', true);
    wait(SAVING_MIN_MS * 2);
    expect(shown()).toBe('saving');
    expect(seen).toEqual(['pending', 'saving']);
  });

  it('keeps the "Vistað" label until the next edit, which shows as pending without it', () => {
    sky.update('saving', true);
    sky.update('saved', false);
    expect(sky.getSnapshot()).toEqual({ sky: 'saved', label: true });
    wait(60_000);
    expect(sky.getSnapshot()).toEqual({ sky: 'saved', label: true });
    sky.update('idle', true);
    expect(sky.getSnapshot()).toEqual({ sky: 'pending', label: false });
  });

  it('shows a problem at once, even during saving\'s minimum, and it persists', () => {
    for (const state of ['error', 'signed_out', 'conflict'] as const) {
      const timeline = new SkyTimeline();
      timeline.update('saving', true);
      vi.advanceTimersByTime(SAVING_DELAY_MS + 10);
      expect(timeline.getSnapshot().sky).toBe('saving');
      timeline.update(state, true);
      expect(timeline.getSnapshot()).toEqual({ sky: 'problem', label: true });
      vi.advanceTimersByTime(60_000);
      expect(timeline.getSnapshot()).toEqual({ sky: 'problem', label: true });
      timeline.dispose();
    }
  });

  it('a retry after a problem shows pending until it has lasted 300 ms', () => {
    sky.update('error', true);
    sky.update('saving', true);
    expect(shown()).toBe('pending');
    wait(SAVING_DELAY_MS);
    expect(shown()).toBe('saving');
  });

  it('shows the tab\'s restored copy as restored, without its label', () => {
    sky.update('restored', true);
    expect(sky.getSnapshot()).toEqual({ sky: 'restored', label: false });
  });

  it('starts no timer after dispose', () => {
    sky.update('saving', true);
    sky.dispose();
    wait(SAVING_DELAY_MS * 10);
    expect(shown()).toBe('pending');
  });
});
