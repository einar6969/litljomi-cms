// @vitest-environment jsdom
// „Virkni“ in the browser (editor/home/ActivityLog.tsx; decision 111.5): a line opens to its entries, and
// „Sýna eldri“ adds older lines in place, says how many, and takes the focus to the first of them.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityItem, ActivityLine } from '@/editor/activity-line';
import type { ActivityCursor } from '@/editor/history';
import { t } from '@/i18n/is';

vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
const readJson = vi.hoisted(() => vi.fn());
vi.mock('@/editor/read-fetch', () => ({ readJson }));
const { ActivityLog } = await import('../ActivityLog');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = t.home;
const line = (key: string, day: string, extra: Partial<ActivityLine> = {}): ActivityLine => ({
  key, day, dayLabel: `dagur ${day}`, kind: 'published', proven: false, who: { initials: 'AJ', tone: 'you' }, lead: 'Þú birtir', what: `Frétt ${key}`, tail: '', meta: ['Fréttir'], times: '',
  from: null, to: { at: `${day}T10:00:00Z`, time: '10:00' }, href: `/t/acme/news/${key}`, pictures: [], items: [], ...extra,
});
const items = (n: number): ActivityItem[] => Array.from({ length: n }, (_, i) => ({ key: `i${i}`, title: `Færsla ${i}`, detail: '', at: '2026-12-18T10:00:00Z', time: '10:00', href: `/t/acme/news/i${i}` }));
const NEXT: ActivityCursor = { at: '2026-12-17T10:00:00.123456+00:00', key: 'p:b' };

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  readJson.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = (first: ActivityLine[], props: Partial<Parameters<typeof ActivityLog>[0]> = {}) =>
  act(async () => root.render(<ActivityLog tenantSlug="acme" first={first} opened={first.length} next={NEXT} failed={false} showWaiting={false} {...props} />));
const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === text);
const press = (el: HTMLElement | undefined) => act(async () => el!.click());
const headings = () => [...container.querySelectorAll('h3')].map((el) => el.textContent);
const shown = () => [...container.querySelectorAll('[data-line] .home-ev-title')].map((el) => el.textContent);
const status = () => container.querySelector('[role="status"]')!.textContent;

describe('„Sýna eldri“', () => {
  it('reads from the cursor, adds below, says how many and focuses the first new day', async () => {
    readJson.mockResolvedValue({ ok: true, body: { lines: [line('b', '2026-12-15'), line('c', '2026-12-14')], next: null } });
    await render([line('a', '2026-12-18')]);
    await press(button(h.older));
    expect(readJson.mock.calls).toEqual([[`/t/acme/account/activity?${new URLSearchParams(NEXT).toString()}`]]);
    expect(shown()).toEqual(['Frétt a', 'Frétt b', 'Frétt c']);
    expect(status()).toBe('2 línur bættust við');
    expect(document.activeElement?.textContent).toBe('dagur 2026-12-15');
    // The end of the record takes the button's place.
    expect(button(h.older)).toBeUndefined();
    expect(container.textContent).toContain(h.olderNone);
  });

  it('goes on under a day already begun, without a second heading, and focuses its first new line', async () => {
    readJson.mockResolvedValue({ ok: true, body: { lines: [line('b', '2026-12-18'), line('c', '2026-12-14')], next: NEXT } });
    await render([line('a', '2026-12-18')]);
    await press(button(h.older));
    expect(headings()).toEqual(['dagur 2026-12-18', 'dagur 2026-12-14']);
    expect(document.activeElement?.getAttribute('href')).toBe('/t/acme/news/b');
    expect(button(h.older)).toBeDefined();
  });

  it('shows the lines the first page held back before it reads any more', async () => {
    await render([line('a', '2026-12-18'), line('b', '2026-12-17'), line('c', '2026-12-16')], { opened: 2 });
    expect(shown()).toEqual(['Frétt a', 'Frétt b']);
    await press(button(h.older));
    expect(shown()).toEqual(['Frétt a', 'Frétt b', 'Frétt c']);
    expect(status()).toBe('1 lína bættist við');
    expect(document.activeElement?.textContent).toBe('dagur 2026-12-16');
    expect(readJson).not.toHaveBeenCalled();
    readJson.mockResolvedValue({ ok: true, body: { lines: [], next: null } });
    await press(button(h.older));
    expect(readJson).toHaveBeenCalledTimes(1);
  });

  it('says there is nothing older, with the focus on it, when the next page is empty', async () => {
    readJson.mockResolvedValue({ ok: true, body: { lines: [], next: null } });
    await render([line('a', '2026-12-18')]);
    await press(button(h.older));
    expect(document.activeElement?.textContent).toBe(h.olderNone);
    expect(status()).toBe('');
  });

  it('keeps its place and the focus while it reads, and asks once', async () => {
    let answer!: (value: unknown) => void;
    readJson.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render([line('a', '2026-12-18')]);
    const older = button(h.older)!;
    older.focus();
    await press(older);
    expect(older.textContent).toBe(h.olderLoading);
    expect(document.activeElement).toBe(older);
    await press(older);
    expect(readJson).toHaveBeenCalledTimes(1);
    await act(async () => answer({ ok: true, body: { lines: [], next: null } }));
  });

  it('keeps what is shown when it fails, says so, and tries again from the same place', async () => {
    readJson.mockResolvedValueOnce({ ok: false, code: 'error' }).mockResolvedValueOnce({ ok: true, body: { lines: [line('b', '2026-12-15')], next: null } });
    await render([line('a', '2026-12-18')]);
    await press(button(h.older));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(h.olderFailed);
    expect(shown()).toEqual(['Frétt a']);
    await press(button(h.olderRetry));
    expect(readJson.mock.calls[1]).toEqual(readJson.mock.calls[0]);
    expect(shown()).toEqual(['Frétt a', 'Frétt b']);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('asks for the newest when the page could not read it, and for all that waits as the page lists it', async () => {
    readJson.mockResolvedValue({ ok: true, body: { lines: [line('a', '2026-12-18')], next: null } });
    await render([], { failed: true, next: null, showWaiting: true });
    await press(button(h.olderRetry));
    expect(readJson.mock.calls).toEqual([['/t/acme/account/activity?breytingar=1']]);
    expect(shown()).toEqual(['Frétt a']);
  });

  it('takes an answer that is no page as a failure', async () => {
    readJson.mockResolvedValue({ ok: true, body: { error: 'x' } });
    await render([line('a', '2026-12-18')]);
    await press(button(h.older));
    expect(button(h.olderRetry)).toBeDefined();
  });
});

describe('a line about several entries', () => {
  const several = (n: number) => line('g', '2026-12-18', { what: `${n} færslur`, meta: ['Færsla 0, Færsla 1 og fleiri'], href: null, items: items(n) });
  const titles = () => [...container.querySelectorAll('.home-ev-items .home-ev-title')].map((el) => el.textContent);

  it('is a button named by all it says, and opens and closes', async () => {
    await render([several(3)]);
    const toggle = container.querySelector<HTMLButtonElement>('[data-line] > button')!;
    expect(toggle.textContent).toContain('Þú birtir 3 færslur Færsla 0, Færsla 1 og fleiri · 10:00');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await press(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).not.toBeNull();
    expect(titles()).toEqual(['Færsla 0', 'Færsla 1', 'Færsla 2']);
    await press(toggle);
    expect(titles()).toEqual([]);
  });

  it('opens to eight, and to the rest on request with the focus on the ninth', async () => {
    await render([several(11)]);
    await press(container.querySelector<HTMLButtonElement>('[data-line] > button')!);
    expect(titles()).toHaveLength(8);
    await press(button('Sýna 3 til viðbótar'));
    expect(titles()).toHaveLength(11);
    expect(document.activeElement?.getAttribute('href')).toBe('/t/acme/news/i8');
  });
});

it('marks green only what is proven', async () => {
  await render([line('a', '2026-12-18', { proven: true }), line('b', '2026-12-18')]);
  expect([...container.querySelectorAll('.home-ev-badge')].map((el) => el.classList.contains('home-ev-proven'))).toEqual([true, false]);
});

it('is no link where there is nothing to open', async () => {
  await render([line('a', '2026-12-18', { href: null })]);
  expect(container.querySelector('[data-line] a, [data-line] button')).toBeNull();
});
