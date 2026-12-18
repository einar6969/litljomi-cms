// @vitest-environment jsdom
// Universal search's palette (ui/SearchPalette.tsx): the places filtered with nothing read; from two
// characters one search 200 ms after the last key, the one before aborted, nothing kept; the arrows
// and Enter over one listbox.
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/editor/EntryThumb', () => ({ EntryThumb: ({ assetId }: { assetId: string | null }) => <span data-thumb={assetId ?? ''} /> }));

const { default: SearchPalette } = await import('../SearchPalette');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PLACES = [
  { label: 'Fréttir', href: '/t/acme/news' },
  { label: 'Viðburðir', href: '/t/acme/event' },
  { label: 'Ruslakarfa', href: '/t/acme/trash' },
];
const hit = (n: number, title: string | null = `Jól ${n}`) => ({ id: `e${n}`, type: 'news', typeLabel: 'Fréttir', title, status: 'published', href: `/t/acme/news/e${n}`, thumb: null, pictured: true });

let container: HTMLDivElement;
let root: Root;
let requests: { url: string; signal: AbortSignal }[];
let reply: (url: string) => Promise<Response>;
const onClosed = vi.fn();

beforeEach(async () => {
  vi.useFakeTimers();
  push.mockClear();
  onClosed.mockClear();
  requests = [];
  reply = async () => Response.json({ hits: [hit(1), hit(2, null)] });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      requests.push({ url, signal: init.signal! });
      return reply(url);
    }),
  );
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<SearchPalette tenantSlug="acme" places={PLACES} onClosed={onClosed} returnFocus={createRef()} />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const input = () => document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const options = () => [...document.querySelectorAll<HTMLLIElement>('[role="option"]')].map((li) => li.textContent);
const selected = () => document.querySelector('[role="option"][aria-selected="true"]')?.textContent;
const status = () => document.querySelector('[role="status"]')?.textContent ?? '';

async function type(value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input(), value);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
async function press(key: string) {
  await act(async () => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

describe('the search palette', () => {
  it('opens on the field, a combobox over the places, with nothing asked', async () => {
    expect(document.activeElement).toBe(input());
    expect(input().getAttribute('aria-label')).toBe(t.search.label);
    expect(input().getAttribute('aria-controls')).toBe(document.querySelector('[role="listbox"]')!.id);
    expect(options()).toEqual(['Fréttir', 'Viðburðir', 'Ruslakarfa']);
    expect(selected()).toBe('Fréttir');
    expect(input().getAttribute('aria-activedescendant')).toBe(document.querySelector('[role="option"]')!.id);
    expect(requests).toEqual([]);
  });

  it('filters the places as typed, case and accents as Icelandic has them, and searches nothing for one character', async () => {
    await type('r');
    expect(options()).toEqual(['Fréttir', 'Viðburðir', 'Ruslakarfa']);
    expect(status()).toBe(t.search.minChars);
    await wait(1000);
    expect(requests).toEqual([]);
    await type('VIÐ');
    expect(options().slice(0, 1)).toEqual(['Viðburðir']);
  });

  it('searches 200 ms after the last key, once, aborting the one before', async () => {
    await type('jó');
    await wait(150);
    expect(requests).toEqual([]);
    expect(status()).toBe(t.search.loading);
    await type('jól');
    await wait(199);
    expect(requests).toEqual([]);
    await wait(1);
    expect(requests.map((r) => r.url)).toEqual([`/t/acme/search?q=${encodeURIComponent('jól')}`]);
    await wait(0);
    expect(options()).toEqual([`Jól 1Fréttir · ${t.entries.statuses.published}`, `${t.entries.untitled}Fréttir · ${t.entries.statuses.published}`]);
    expect(status()).toBe('');

    // A request on its way is aborted by the next query.
    let hold!: () => void;
    reply = () => new Promise((resolve) => (hold = () => resolve(Response.json({ hits: [] }))));
    await type('jóla');
    await wait(200);
    await type('jólak');
    expect(requests.at(-2)!.signal.aborted).toBe(true);
    hold();
  });

  it('asks again for a query typed again: nothing is kept', async () => {
    for (const q of ['jól', 'jó', 'jól']) {
      await type(q);
      await wait(250);
    }
    expect(requests.map((r) => new URL(r.url, 'http://x').searchParams.get('q'))).toEqual(['jól', 'jó', 'jól']);
  });

  it('says when nothing is found, and when the search failed', async () => {
    reply = async () => Response.json({ hits: [] });
    await type('xyz');
    await wait(250);
    expect(status()).toBe(t.search.none);
    reply = async () => new Response('', { status: 500 });
    await type('xyzw');
    await wait(250);
    expect(status()).toBe(t.search.failed);
  });

  it('moves with the arrows, round the ends, and opens with Enter', async () => {
    await type('jól');
    await wait(250);
    expect(selected()).toContain('Jól 1');
    await press('ArrowDown');
    expect(selected()).toContain(t.entries.untitled);
    await press('ArrowDown');
    expect(selected()).toContain('Jól 1');
    await press('ArrowUp');
    expect(selected()).toContain(t.entries.untitled);
    await press('Enter');
    expect(push).toHaveBeenCalledExactlyOnceWith('/t/acme/news/e2');
  });

  it('opens a place on Enter with nothing typed', async () => {
    await press('ArrowUp');
    await press('Enter');
    expect(push).toHaveBeenCalledExactlyOnceWith('/t/acme/trash');
  });
});
