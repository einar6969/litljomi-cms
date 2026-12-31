// @vitest-environment jsdom
// A photo request's page (architecture §8.1): what it says, what it asks for before anything is sent, and each photo's line.
// The order of what is sent is photo-sender.test.ts's.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { LinkAnswer } from '@/lib/link-fetch';
import type { PhotoRequestInfo } from '@/lib/photo-request';
import { PhotoRequestPage } from '../PhotoRequestPage';
import type { SenderDeps } from '../photo-sender';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const s = t.photoRequests.sender;
const KEY = 'k'.repeat(43);
const ASKED: PhotoRequestInfo = { workspace: 'Sýnishorn $&', asked: 'Þrjár myndir\naf <b>inngangi</b>', last_day: '2027-01-14', shape: 'landscape', min_width: 1600, min_height: 1200, places_left: 40 };
const ok = (body: unknown): LinkAnswer => ({ status: 200, body });
const ended: LinkAnswer = { status: 404, body: { error: 'ended' } };

let container: HTMLDivElement;
let root: Root;
let asked: PhotoRequestInfo;
const request = vi.fn<(act: 'open' | 'place' | 'arrived', body: Record<string, unknown>) => Promise<LinkAnswer>>();
const put = vi.fn<SenderDeps['put']>();
beforeEach(() => {
  asked = ASKED;
  request.mockReset().mockImplementation(async (what) => ok(what === 'open' ? asked : what === 'place' ? { place: 'p', url: 'https://storage.example/1' } : { result: 'received' }));
  put.mockReset().mockResolvedValue(true);
  window.history.replaceState(null, '', `#${KEY}`);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const show = () => act(async () => root.render(<PhotoRequestPage request={request} put={put} pause={async () => undefined} />));
const text = () => container.textContent!;
const button = (words: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === words);
const click = (words: string) => act(async () => button(words)!.click());
const chooser = () => container.querySelector<HTMLInputElement>('input[type="file"]')!;
const type = (value: string) =>
  act(async () => {
    const el = container.querySelector<HTMLInputElement>('input[type="text"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const choose = (...files: File[]) =>
  act(async () => {
    Object.defineProperty(chooser(), 'files', { value: files, configurable: true });
    chooser().dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((done) => setTimeout(done, 5));
  });
const photo = (name = 'IMG_1.jpg', mime = 'image/jpeg') => new File(['x'], name, { type: mime });
const lines = () => [...container.querySelectorAll('[data-testid="photo-line"]')].map((li) => li.textContent);
/** Whether the browser would ask before the page is left. */
const asksToLeave = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

describe('what is asked', () => {
  it('stands in the editor\'s words, with the site, the last day, the shape and the size', async () => {
    await show();
    expect(container.querySelector('h1')!.textContent).toBe('Sýnishorn $& biður um myndir');
    for (const words of [ASKED.asked, '14. janúar', 'Á breiddina', 'Minnst 1600 × 1200 px']) expect(text()).toContain(words);
    expect(request.mock.calls).toEqual([['open', { key: KEY }]]);
  });

  it('says what sending means before the button that sends', async () => {
    await show();
    const rights = [...container.querySelectorAll('p')].find((el) => el.textContent === 'Myndum sem ekki eru teknar í myndasafnið er eytt innan 30 daga frá lokun beiðninnar.')!;
    expect(rights.compareDocumentPosition(button(s.choose)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text()).toContain(s.rights.replace('{site}', () => ASKED.workspace));
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    expect(chooser().accept).toBe('image/jpeg,image/png,image/webp');
    expect(chooser().multiple).toBe(true);
  });

  it('is nothing but that the link is not active, for a link that isn\'t open or an address without a key', async () => {
    request.mockResolvedValue(ended);
    await show();
    expect(text()).toBe(s.ended);
    await act(async () => root.unmount());
    root = createRoot(container);
    window.history.replaceState(null, '', window.location.pathname);
    request.mockClear();
    await show();
    expect(text()).toBe(s.ended);
    expect(request).not.toHaveBeenCalled();
  });

  it('takes a 200 whose body could not be read for no answer', async () => {
    request.mockResolvedValueOnce({ status: 200, body: null });
    await show();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(s.failed);
  });

  it('can be read again when it could not be', async () => {
    request.mockResolvedValueOnce({ status: 0, body: null });
    await show();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(s.failed);
    await click(s.again);
    expect(text()).toContain('14. janúar');
    expect(document.activeElement).toBe(container.querySelector('h1'));
  });
});

describe('sending', () => {
  it('waits for a name', async () => {
    await show();
    const opened = vi.spyOn(chooser(), 'click').mockImplementation(() => undefined);
    await click(s.choose);
    expect(container.querySelector('.err')!.textContent).toBe(s.needName);
    expect(document.activeElement).toBe(container.querySelector('input[type="text"]'));
    await type(' \u200b ');
    await click(s.choose);
    expect(opened).not.toHaveBeenCalled();
    await type('Jóna ');
    expect(container.querySelector('.err')).toBeNull();
    await click(s.choose);
    expect(opened).toHaveBeenCalledOnce();
  });

  it('gives each photo a line, says why one was refused, and never shows a picture', async () => {
    await show();
    await type('Jóna ');
    await choose(photo(), photo('IMG_2.HEIC', 'image/heic'));
    expect(lines()).toEqual([`IMG_1.jpg${s.arrived}`, `IMG_2.HEIC${s.reasons.type}`]);
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Takk. 1 mynd er komin til skila. 1 mynd komst ekki til skila.');
    expect(request.mock.calls.find(([what]) => what === 'place')![1]).toMatchObject({ key: KEY, name: 'Jóna' });
    expect(container.querySelector('img')).toBeNull();
    expect(button(s.chooseMore)).toBeDefined();
  });

  it('says how far it has come, and asks before the page is left only meanwhile', async () => {
    let finish!: (done: boolean) => void;
    put.mockImplementation((_url, _file, _type, onProgress) => {
      onProgress(0.4);
      return new Promise((done) => (finish = done));
    });
    await show();
    await type('Jóna');
    expect(asksToLeave()).toBe(false);
    await choose(photo());
    expect(lines()).toEqual(['IMG_1.jpgSendi… 40 %']);
    expect(text()).toContain(s.running.replace('{done}', '0').replace('{total}', '1'));
    expect(asksToLeave()).toBe(true);
    await act(async () => finish(true));
    expect(lines()).toEqual([`IMG_1.jpg${s.arrived}`]);
    expect(asksToLeave()).toBe(false);
  });

  it('offers a photo that failed again', async () => {
    let down = true;
    const answer = request.getMockImplementation()!;
    request.mockImplementation(async (what, body) => (what === 'place' && down ? { status: 0, body: null } : answer(what, body)));
    await show();
    await type('Jóna');
    await choose(photo());
    expect(lines()[0]).toContain(s.reasons.connection);
    down = false;
    await act(async () => container.querySelector<HTMLButtonElement>(`[aria-label="${s.again}: IMG_1.jpg"]`)!.click());
    expect(lines()).toEqual([`IMG_1.jpg${s.arrived}`]);
  });

  it('says how many more there is room for when it nears the end, and when there is none', async () => {
    await show();
    expect(text()).not.toContain('í viðbót');
    await act(async () => root.unmount());
    root = createRoot(container);
    asked = { ...ASKED, places_left: 2 };
    await show();
    expect(text()).toContain('Hægt er að senda 2 myndir í viðbót.');
    await type('Jóna');
    await choose(photo(), photo('b.jpg'), photo('c.jpg'));
    expect(text()).toContain(s.noneLeft);
    expect(text()).toContain('1 mynd komst ekki að og var ekki send.');
    expect(button(s.chooseMore)).toBeUndefined();
  });

  it('keeps what was sent in view when the link ends meanwhile, and sends no more', async () => {
    await show();
    await type('Jóna');
    await choose(photo());
    request.mockResolvedValue(ended);
    await choose(photo('b.jpg'));
    expect(lines()).toEqual([`IMG_1.jpg${s.arrived}`, `b.jpg${s.reasons.ended}`]);
    expect(text()).toContain(s.endedMeanwhile);
    expect(button(s.chooseMore)).toBeUndefined();
  });

  it('puts the focus on the line, and on what takes the place of „Velja myndir“, when the pressed button goes', async () => {
    const answer = request.getMockImplementation()!;
    request.mockImplementation(async (what, body) => (what === 'place' ? { status: 0, body: null } : answer(what, body)));
    asked = { ...ASKED, places_left: 1 };
    await show();
    await type('Jóna');
    await choose(photo());
    request.mockImplementation(answer);
    const again = container.querySelector<HTMLButtonElement>(`[aria-label="${s.again}: IMG_1.jpg"]`)!;
    again.focus();
    let held: Element | null = null;
    put.mockImplementation(async () => ((held = document.activeElement), true));
    await act(async () => again.click());
    expect((held as Element | null)?.getAttribute('data-testid')).toBe('photo-line');

    await act(async () => root.unmount());
    root = createRoot(container);
    await show();
    await type('Jóna');
    button(s.choose)!.focus();
    await choose(photo());
    expect(document.activeElement!.textContent).toBe(s.noneLeft);
  });

  it('says that some were left out where a screen reader hears it', async () => {
    asked = { ...ASKED, places_left: 1 };
    await show();
    const region = container.querySelector('.pho-dropped')!;
    expect(region.getAttribute('aria-live')).toBe('polite');
    await type('Jóna');
    await choose(photo(), photo('b.jpg'));
    expect(region.isConnected).toBe(true);
    expect(region.textContent).toBe('1 mynd komst ekki að og var ekki send.');
  });

  it('stops when another link is opened in the same tab, and shows what that one asks', async () => {
    const other = 'o'.repeat(43);
    let signal!: AbortSignal;
    put.mockImplementation((_url, _file, _type, _onProgress, given) => new Promise((done) => ((signal = given), given.addEventListener('abort', () => done(false)))));
    await show();
    await type('Jóna');
    await choose(photo(), photo('b.jpg'), photo('c.jpg'));
    expect(asksToLeave()).toBe(true);
    request.mockClear();
    asked = { ...ASKED, asked: 'Myndir af garðinum' };
    await act(async () => {
      window.history.replaceState(null, '', `#${other}`);
      window.dispatchEvent(new Event('hashchange'));
      await new Promise((done) => setTimeout(done, 5));
    });
    expect(signal.aborted).toBe(true);
    expect(request.mock.calls).toEqual([['open', { key: other }]]);
    expect(text()).toContain('Myndir af garðinum');
    expect(lines()).toEqual([]);
    expect(asksToLeave()).toBe(false);
  });
});
