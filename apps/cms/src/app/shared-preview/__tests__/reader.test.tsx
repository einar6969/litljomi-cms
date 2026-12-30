// @vitest-environment jsdom
// A shared preview's page (architecture §7.5): what it sends and when, and what it says of each answer.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { SharedPreviewReader } from '../SharedPreviewReader';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const r = t.sharedPreview.reader;
const KEY = 'k'.repeat(43);
const LINK = { workspace: 'Sýnishorn', question: 'Er dagsetningin <b>rétt</b>?', copy: 1 };
const URL_OK = 'https://demo.example/api/cms/preview?token=a.b';

type Answer = { status: number; body: unknown };
const ok = (body: unknown): Answer => ({ status: 200, body });
const no = (status: number, error: string): Answer => ({ status, body: { error } });

let container: HTMLDivElement;
let root: Root;
const request = vi.fn<(act: 'read' | 'open' | 'answer', body: Record<string, unknown>) => Promise<Answer>>();
const tab = { navigate: vi.fn(), close: vi.fn() };
const openTab = vi.fn<() => typeof tab | null>();
const navigateHere = vi.fn();
beforeEach(() => {
  for (const mock of [request, tab.navigate, tab.close, openTab, navigateHere]) mock.mockReset();
  openTab.mockReturnValue(tab);
  request.mockImplementation(async (what) => ok(what === 'read' ? LINK : what === 'open' ? { url: URL_OK, copy: 1 } : { answered: true }));
  // Not by `location.hash`, whose event would come later, into the test.
  window.history.replaceState(null, '', `#${KEY}`);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const show = () => act(async () => root.render(<SharedPreviewReader request={request} openTab={openTab} navigateHere={navigateHere} />));
const button = (words: string) => [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith(words))!;
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const radio = (value: string) => container.querySelector<HTMLInputElement>(`input[value="${value}"]`)!;
const type = (selector: string, value: string) =>
  act(async () => {
    const el = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const sent = (what: string) => request.mock.calls.filter(([act]) => act === what).map(([, body]) => body);
const heading = () => container.querySelector('h1')!.textContent;

describe('reading the link', () => {
  it('sends the key it has in the fragment, once, and shows the question as plain text', async () => {
    await show();
    expect(request.mock.calls).toEqual([['read', { key: KEY }]]);
    expect(container.textContent).toContain(LINK.question);
    expect(container.querySelector('b')).toBeNull();
    expect(container.innerHTML).not.toContain(KEY);
  });
  it('says one thing of a link that is not open, and asks nothing without a key', async () => {
    request.mockResolvedValue(no(404, 'ended'));
    await show();
    expect(heading()).toBe(r.ended);
    await act(async () => root.unmount());
    root = createRoot(container);
    request.mockClear();
    window.history.replaceState(null, '', window.location.pathname);
    await show();
    expect(heading()).toBe(r.ended);
    expect(request).not.toHaveBeenCalled();
  });
  it('tries again when the connection failed', async () => {
    request.mockResolvedValueOnce({ status: 0, body: null });
    await show();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(r.failed);
    await click(button(r.retry));
    expect(container.textContent).toContain(LINK.question);
  });
  it('reads another link opened in the same tab', async () => {
    await show();
    window.history.replaceState(null, '', `#${'z'.repeat(43)}`);
    await act(async () => void window.dispatchEvent(new HashChangeEvent('hashchange')));
    expect(sent('read')).toContainEqual({ key: 'z'.repeat(43) });
  });
});

describe('opening the preview', () => {
  it('opens in a tab made in the click itself, and again', async () => {
    await show();
    await click(button(r.open));
    expect(openTab).toHaveBeenCalledOnce();
    expect(tab.navigate).toHaveBeenCalledExactlyOnceWith(URL_OK);
    expect(navigateHere).not.toHaveBeenCalled();
    expect(button(r.openAgain)).toBeDefined();
  });
  it('opens here where the browser gave no tab, and goes nowhere but to an address of the web', async () => {
    openTab.mockReturnValue(null);
    await show();
    await click(button(r.open));
    expect(navigateHere).toHaveBeenCalledExactlyOnceWith(URL_OK);
    navigateHere.mockClear();
    request.mockResolvedValue(ok({ url: 'javascript:alert(1)', copy: 1 }));
    await click(button(r.openAgain));
    expect(navigateHere).not.toHaveBeenCalled();
  });
  it('closes the tab again when there is nothing to show, and ends with the link', async () => {
    await show();
    request.mockResolvedValue(no(409, 'unavailable'));
    await click(button(r.open));
    expect(tab.close).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(r.unavailable);
    request.mockResolvedValue(no(404, 'ended'));
    await click(button(r.open));
    expect(heading()).toBe(r.ended);
  });
});

describe('answering', () => {
  it('asks for a verdict, a name, and what has to change, and sends nothing until they are there', async () => {
    await show();
    await click(button(r.send));
    expect([...container.querySelectorAll('.err')].map((e) => e.textContent)).toEqual([r.choose, r.needName]);
    await click(radio('change'));
    await type('input[type="text"]', ' Jóna ');
    await click(button(r.send));
    expect([...container.querySelectorAll('.err')].map((e) => e.textContent)).toEqual([r.needComment]);
    expect(document.activeElement?.tagName).toBe('TEXTAREA');
    expect(sent('answer')).toEqual([]);
    await type('textarea', 'Röng dagsetning');
    await click(button(r.send));
    expect(sent('answer')).toEqual([{ key: KEY, copy: 1, name: 'Jóna', verdict: 'change', comment: 'Röng dagsetning' }]);
    expect(heading()).toBe(r.thanks);
    expect(document.activeElement).toBe(container.querySelector('h1'));
  });
  it('to a copy that has been replaced: keeps what was typed, and answers the one that is opened next', async () => {
    await show();
    await click(radio('ok'));
    await type('input[type="text"]', 'Jóna');
    request.mockImplementation(async (what) => (what === 'open' ? ok({ url: URL_OK, copy: 2 }) : no(409, 'changed')));
    await click(button(r.send));
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(r.changed);
    expect(container.querySelector<HTMLInputElement>('input[type="text"]')!.value).toBe('Jóna');
    await click(button(r.open));
    request.mockResolvedValue(ok({ answered: true }));
    await click(button(r.send));
    expect(sent('answer').map((a) => a.copy)).toEqual([1, 2]);
  });
  it.each([
    ['full', r.full],
    ['error', r.failed],
  ])('says so: %s', async (code, words) => {
    await show();
    await click(radio('ok'));
    await type('input[type="text"]', 'Jóna');
    request.mockResolvedValue(no(409, code));
    await click(button(r.send));
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(words);
  });
});
