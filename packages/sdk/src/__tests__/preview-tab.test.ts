// @vitest-environment jsdom
// Which preview a tab shows (preview-tab.ts). Each case is one tab, whose page is loaded again and again; what the
// browser holds meanwhile is the preview the page is given. The whole of it, with two tabs: apps/cms/e2e/shared-preview.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withPreviewMark } from '../preview-cookie.ts';
import { forgetPreview, isOfAnotherPreview } from '../preview-tab.ts';

const A = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const B = '7a1c2d3e-4f50-4617-8899-aabbccddeeff';

beforeEach(() => {
  vi.useFakeTimers();
  window.sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
/** A load of the page at `address`, given the preview `held`: whether it is another's than the tab's. */
function load(address: string, held: string): boolean {
  window.history.replaceState({ a: 'state' }, '', address);
  const another = isOfAnotherPreview(held);
  vi.runAllTimers();
  return another;
}
/** The preview route leads this tab to the page. */
const opened = (id: string, path = '/events/x') => load(withPreviewMark(path, id), id);
const address = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

describe('a tab and the preview the browser holds', () => {
  it('a preview opened here is shown, and again as the page is reloaded or another is read', () => {
    expect(opened(A)).toBe(false);
    expect(load('/events/x', A)).toBe(false);
    expect(load('/events', A)).toBe(false);
  });
  it('one opened in another tab ends this one, each time the page is loaded', () => {
    opened(A);
    expect(load('/events/x', B)).toBe(true);
    expect(load('/events', B)).toBe(true);
    // Opened again there, this one goes on.
    expect(load('/events/x', A)).toBe(false);
  });
  it('one opened in this very tab ends nothing, and is the tab\'s from then on', () => {
    opened(A);
    expect(opened(B, '/events/y')).toBe(false);
    expect(load('/events/y', B)).toBe(false);
    expect(load('/events/y', A)).toBe(true);
  });
  it('the same one opened again is the same, as when an editor presses „Forskoða“ twice', () => {
    opened(A);
    expect(opened(A)).toBe(false);
  });
  it('a tab that opened none shows the one there is, and is then its own', () => {
    expect(load('/events/x', A)).toBe(false);
    expect(load('/events/x', B)).toBe(true);
  });
  it('another opened while this one was on its way here is another', () => {
    expect(load(withPreviewMark('/events/x', A), B)).toBe(true);
    expect(load('/events/x', B)).toBe(true);
  });
  it('a preview that has been left is forgotten', () => {
    opened(A);
    forgetPreview();
    expect(load('/', B)).toBe(false);
  });
  it('a browser that keeps nothing never ends one', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(opened(A)).toBe(false);
    expect(load('/events/x', B)).toBe(false);
  });
});

describe('the address', () => {
  it('is the page\'s own again, so that a reload or a copy of it opens nothing', () => {
    opened(A, '/events/x?y=1');
    expect(address()).toBe('/events/x?y=1');
  });
  it('keeps a fragment of its own, and shows the place it names', () => {
    document.body.innerHTML = '<h2 id="dagskra">Dagskrá</h2>';
    const shown = vi.fn();
    document.getElementById('dagskra')!.scrollIntoView = shown;
    opened(A, '/events/x#dagskra');
    expect(address()).toBe('/events/x#dagskra');
    expect(shown).toHaveBeenCalledTimes(1);
  });
  it('is left alone when nothing was opened', () => {
    const replaced = vi.spyOn(window.history, 'replaceState');
    load('/events/x#dagskra', A);
    expect(address()).toBe('/events/x#dagskra');
    expect(replaced).toHaveBeenCalledTimes(1); // the load itself
  });
});
