// @vitest-environment jsdom
// WR-12: the page of a new entry when the browser's history brings it back. It leads to the entry made there,
// asked for once, and waits for a save that is still on its way; any other new page is an empty form.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const router = { refresh: vi.fn(), replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../form/EntryForm', () => ({ EntryForm: ({ fresh }: { fresh: { slot: string; pageId: string } }): ReactNode => <p data-testid="form">{`${fresh.slot} ${fresh.pageId}`}</p> }));
const { NewEntryForm } = await import('../form/NewEntryForm');
const { moveAddress, noteMade } = await import('../new-entry');
const { noteNavigation } = await import('@/lib/navigating');
const { noteSave } = await import('../seen-versions');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NEW = '/t/acme/news/_new';
const made = (n: number) => `00000000-0000-4000-8000-0000000000e${n}`;
let container: HTMLDivElement;
let root: Root;
const render = (pageId: string) =>
  act(async () => root.render(<NewEntryForm another="n1" pageId={pageId} type="news" tenant={{ id: 't1', slug: 'acme' }} userId="u" fields={[]} schemaVersion={1} titleKey="title" />));
const form = () => container.querySelector('[data-testid="form"]')?.textContent;
/** The place in the browser's history that is open, where the browser says it (jsdom does not). */
const at = (key: string) => Object.defineProperty(window, 'navigation', { configurable: true, value: { currentEntry: { key } } });

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', NEW);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  delete (window as { navigation?: unknown }).navigation;
  vi.useRealTimers();
});

describe('the page of a new entry', () => {
  it('is an empty form, and asks for no other page', async () => {
    await render('p1');
    expect(form()).toBe('new:t1:news:n1 p1');
    expect([router.refresh, router.replace].map((f) => f.mock.calls.length)).toEqual([0, 0]);
  });

  it('read again under the editor it stays the form it is, of the same entry', async () => {
    await render('p1');
    const shown = container.querySelector('[data-testid="form"]');
    await render('p1b');
    expect(container.querySelector('[data-testid="form"]')).toBe(shown);
    expect(form()).toBe('new:t1:news:n1 p1');
  });

  it('brought back at the entry\u2019s own address reads the entry, once, and never shows the empty form', async () => {
    at('h1');
    noteMade('p2', made(2));
    noteMade('h1', made(2));
    window.history.replaceState(null, '', `/t/acme/news/${made(2)}`);
    await render('p2');
    expect(form()).toBeUndefined();
    expect(container.textContent).toContain(t.singleton.opening);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('brought back at the address of a new entry goes to the one made there, also where its page was read again since', async () => {
    noteMade('p3', made(3));
    await render('p3');
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/t/acme/news/${made(3)}`);
    await act(async () => root.unmount());
    root = createRoot(container);
    router.replace.mockClear();
    at('h4');
    noteMade('h4', made(4));
    await render('another');
    expect(form()).toBeUndefined();
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/t/acme/news/${made(4)}`);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('waits for a save that is on its way: made, it leads there; not made, the form opens with what was kept', async () => {
    let answer!: () => void;
    void noteSave('new:t1:news:n1', new Promise<void>((resolve) => (answer = resolve)));
    await render('p5');
    expect(form()).toBeUndefined();
    noteMade('p5', made(5));
    await act(async () => answer());
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/t/acme/news/${made(5)}`);
    await act(async () => root.unmount());
    root = createRoot(container);
    void noteSave('new:t1:news:n1', new Promise<void>((resolve) => (answer = resolve)));
    await render('p6');
    expect(form()).toBeUndefined();
    await act(async () => answer());
    expect(form()).toBe('new:t1:news:n1 p6');
  });
});

describe('the address of an entry just made', () => {
  const to = `/t/acme/news/${made(7)}`;
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));

  it('takes the new page\u2019s place, unless the form is gone or the page is another', () => {
    moveAddress(NEW, to, 999_000, () => false);
    expect(window.location.pathname).toBe(NEW);
    moveAddress('/t/acme/event/_new', to, 999_000, () => true);
    expect(window.location.pathname).toBe(NEW);
    moveAddress(NEW, to, 999_000, () => true);
    expect(window.location.pathname).toBe(to);
  });

  it('waits while a navigation from the form is on its way, which it would undo; arrived, nothing is changed', () => {
    let here = true;
    noteNavigation();
    moveAddress(NEW, to, 999_000, () => here);
    expect(window.location.pathname).toBe(NEW);
    here = false;
    vi.advanceTimersByTime(20_000);
    expect(window.location.pathname).toBe(NEW);
    // One that never arrived holds it back only so long.
    here = true;
    noteNavigation();
    moveAddress(NEW, to, 999_000, () => here);
    vi.advanceTimersByTime(9_999);
    expect(window.location.pathname).toBe(NEW);
    vi.advanceTimersByTime(1);
    expect(window.location.pathname).toBe(to);
    // The one that brought the editor here is over.
    window.history.replaceState(null, '', NEW);
    moveAddress(NEW, to, Date.now() + 1, () => here);
    expect(window.location.pathname).toBe(to);
  });
});
