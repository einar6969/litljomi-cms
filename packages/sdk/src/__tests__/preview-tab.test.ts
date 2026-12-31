// @vitest-environment jsdom
// Which preview a tab shows (preview-tab.ts). Each case is one tab: its pages are loaded, and drawn anew without being
// loaded, while the browser's cookie says which preview it holds. The whole of it, with two tabs and Next.js's own links:
// apps/cms/e2e/shared-preview.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_OPEN_COOKIE, withPreviewMark } from '../preview-cookie.ts';
import { TRY_AGAIN_MS, forgetPreview, holdToPreview, takeAway } from '../preview-tab.ts';

const A = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const B = '7a1c2d3e-4f50-4617-8899-aabbccddeeff';
const out = { ended: vi.fn(), again: vi.fn() };
let stop = () => {};

/** What the preview route sets with the token, in whatever tab it was opened. */
const holds = (id: string | null) => void (document.cookie = `${PREVIEW_OPEN_COOKIE}=${id ?? ''}; path=/${id === null ? '; max-age=0' : ''}`);
const went = () => {
  const ways = [...out.ended.mock.calls.map(() => 'ended'), ...out.again.mock.calls.map(() => 'again')];
  out.ended.mockClear();
  out.again.mockClear();
  return ways.join(' ') || 'stays';
};
/** The page as it is loaded, given the preview the browser holds. `state`: of a history entry gone back to. */
async function load(address: string, held: string, state: unknown = null): Promise<string> {
  stop();
  holds(held);
  document.body.innerHTML = '<h1>Síðan</h1><p><a href="/events">Allir viðburðir</a></p><button>x</button>';
  window.history.replaceState(state, '', address);
  stop = holdToPreview(held, out);
  await vi.runAllTimersAsync();
  return went();
}
/** The preview route leads this tab to the page. */
const opened = (id: string, path = '/events/x') => load(withPreviewMark(path, id), id);
/** The site draws another page in this one: another entry of the history, new text, and no load. */
async function moves(path: string): Promise<string> {
  window.history.pushState({}, '', path);
  document.querySelector('h1')!.firstChild!.nodeValue = `Síðan ${path}`;
  await Promise.resolve();
  return went();
}
const address = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  window.sessionStorage.clear();
});
afterEach(() => {
  stop();
  holds(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a page that is loaded', () => {
  it('a preview opened here is shown, and again as the page is reloaded or another is read', async () => {
    expect(await opened(A)).toBe('stays');
    expect(await load('/events/x', A)).toBe('stays');
    expect(await load('/events', A)).toBe('stays');
  });
  it('one opened in another tab ends this one, each time the page is loaded', async () => {
    await opened(A);
    expect(await load('/events/x', B)).toBe('ended');
    expect(await load('/events', B)).toBe('ended');
    // Opened again there, this one goes on.
    expect(await load('/events/x', A)).toBe('stays');
  });
  it("one opened in this very tab ends nothing, and is the tab's from then on", async () => {
    await opened(A);
    expect(await opened(B, '/events/y')).toBe('stays');
    expect(await load('/events/y', B)).toBe('stays');
    expect(await load('/events/y', A)).toBe('ended');
  });
  it('going back past it ends the older one, and forward again the newer one stands', async () => {
    await opened(A);
    const older = window.history.state;
    await opened(B, '/events/y');
    const newer = window.history.state;
    expect(await load('/events/x', B, older)).toBe('ended');
    expect(await load('/events/y', B, newer)).toBe('stays');
    expect(await load('/events', B)).toBe('stays');
  });
  it('the same one opened again is the same, as when an editor presses „Forskoða“ twice', async () => {
    await opened(A);
    expect(await opened(A)).toBe('stays');
  });
  it('a tab that opened none shows the one there is, and is then its own', async () => {
    expect(await load('/events/x', A)).toBe('stays');
    expect(await load('/events/x', B)).toBe('ended');
  });
  it('another opened while this one was on its way here is another', async () => {
    expect(await load(withPreviewMark('/events/x', A), B)).toBe('ended');
    expect(await load('/events/x', B)).toBe('ended');
  });
  it('a preview that has been left is forgotten, in the history too', async () => {
    await opened(A);
    const { state } = window.history;
    forgetPreview();
    expect(window.history.state).toEqual({});
    expect(await load('/', B)).toBe('stays');
    expect(state).toEqual({ 'cms-preview': A });
  });
  it('a browser that keeps nothing for the tab knows by the history alone', async () => {
    for (const method of ['getItem', 'setItem'] as const)
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
    expect(await opened(A)).toBe('stays');
    // Loaded again, it is the same entry of the tab's history, which knows what it showed.
    expect(await load('/events/x', B, window.history.state)).toBe('ended');
    // Only a new address does it take for the newer one's page, and there the bar says what stands (PreviewOverlay.tsx).
    expect(await load('/events/x', B)).toBe('stays');
  });
});

describe('a page that stands', () => {
  it('goes on with the preview it was opened for, wherever it moves', async () => {
    await opened(A);
    expect(await moves('/events')).toBe('stays');
    expect(await moves('/events/x')).toBe('stays');
  });
  it('ends as soon as it draws anything after another was opened, before it is painted, and once', async () => {
    await opened(A);
    holds(B);
    await vi.advanceTimersByTimeAsync(60_000);
    // Nobody has touched it: what stands there is still its own.
    expect(went()).toBe('stays');
    expect(await moves('/events/x')).toBe('ended');
    expect(await moves('/events')).toBe('stays');
  });
  it('ends by a picture alone, and not by what moves of itself', async () => {
    await opened(A);
    const picture = document.body.appendChild(document.createElement('img'));
    await Promise.resolve();
    holds(B);
    picture.className = 'shown';
    picture.style.opacity = '1';
    await Promise.resolve();
    expect(went()).toBe('stays');
    picture.src = '/published.jpg';
    await Promise.resolve();
    expect(went()).toBe('ended');
  });
  it("does not end by the preview's own bar, which may come late", async () => {
    await opened(A);
    holds(B);
    const bar = document.createElement('div');
    bar.setAttribute('data-cms-preview', '');
    document.body.append(bar);
    await Promise.resolve();
    expect(went()).toBe('stays');
    document.body.append(bar, document.createElement('p'));
    await Promise.resolve();
    expect(went()).toBe('ended');
  });
  it('and when the older is opened again elsewhere, it is this one still', async () => {
    await opened(A);
    holds(B);
    holds(A);
    expect(await moves('/events')).toBe('stays');
  });
  it.each(['click', 'auxclick', 'contextmenu'])('a link followed in it (%s) opens nothing of the newer one', async (way) => {
    await opened(A);
    const press = (selector: string) => {
      const event = new MouseEvent(way, { bubbles: true, cancelable: true });
      const reached = vi.fn();
      document.body.addEventListener(way, reached, { once: true });
      document.querySelector(selector)!.dispatchEvent(event);
      document.body.removeEventListener(way, reached);
      return { stopped: event.defaultPrevented, reached: reached.mock.calls.length === 1, went: went() };
    };
    expect(press('a')).toEqual({ stopped: false, reached: true, went: 'stays' });
    holds(B);
    expect(press('button')).toEqual({ stopped: false, reached: true, went: 'stays' });
    expect(press('a')).toEqual({ stopped: true, reached: false, went: 'ended' });
  });
  it('kept by the browser and shown again, it ends if another has been opened', async () => {
    await opened(A);
    const back = () => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
      return went();
    };
    expect(back()).toBe('stays');
    holds(B);
    expect(back()).toBe('ended');
  });
  it('left in another tab, it is read again as it moves, for it draws what any visitor sees', async () => {
    await opened(A);
    holds(null);
    expect(went()).toBe('stays');
    expect(await moves('/events')).toBe('again');
  });
  it('is left alone where the cookie says nothing: none it can read, or that of SDK 0.5.0', async () => {
    await opened(A);
    stop();
    holds(null);
    stop = holdToPreview(A, out);
    expect(await moves('/events')).toBe('stays');
    holds('1');
    expect(await moves('/events/x')).toBe('stays');
  });
});

describe('the address', () => {
  it("is the page's own again, so that a reload or a copy of it opens nothing", async () => {
    await opened(A, '/events/x?y=1');
    expect(address()).toBe('/events/x?y=1');
  });
  it('is so also when a move within the site brings the mark back, which opens nothing', async () => {
    await opened(A);
    await moves('/events');
    expect(await moves(withPreviewMark('/events/x', A))).toBe('stays');
    expect(address()).toBe('/events/x');
    holds(B);
    expect(await moves(withPreviewMark('/events/x', A))).toBe('ended');
  });
  it('keeps a fragment of its own, and shows the place it names', async () => {
    const shown = vi.fn();
    vi.spyOn(document, 'getElementById').mockImplementation((id) => (id === 'dagskra' ? ({ scrollIntoView: shown } as unknown as HTMLElement) : null));
    await opened(A, '/events/x#dagskra');
    expect(address()).toBe('/events/x#dagskra');
    expect(shown).toHaveBeenCalledTimes(1);
  });
  it("is left alone when it says nothing, and a state of the site's own in the history is kept", async () => {
    await load('/events/x#dagskra', A, { mine: 1 });
    expect(address()).toBe('/events/x#dagskra');
    expect(window.history.state).toEqual({ mine: 1, 'cms-preview': A });
  });
});

describe('a page taken away', () => {
  afterEach(() => document.documentElement.removeAttribute('style'));

  it('is not seen, not even what the site has made visible itself, and is asked for again until it has gone', () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const go = vi.fn();
    takeAway(go);
    expect(document.documentElement.style).toMatchObject({ visibility: 'hidden', opacity: '0' });
    expect(go).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(TRY_AGAIN_MS - 1);
    expect(go).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(go).toHaveBeenCalledTimes(2);
  });
});
