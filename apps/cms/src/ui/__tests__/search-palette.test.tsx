// @vitest-environment jsdom
// Universal search's palette (ui/SearchPalette.tsx): the entries saved last, read once as it opens; the
// places filtered and the open entry's actions found with nothing read; from two characters one search
// 200 ms after the last key, the one before aborted, no search kept; the arrows and Enter over one listbox.
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEntryActions, type EntryActions } from '@/editor/entry-actions';
import { t } from '@/i18n/is';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/editor/EntryThumb', () => ({ EntryThumb: ({ assetId }: { assetId: string | null }) => <span data-thumb={assetId ?? ''} /> }));

const { default: SearchPalette } = await import('../SearchPalette');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PLACES = [
  { label: 'Fréttir', href: '/t/acme/news', icon: 'newspaper' as const },
  { label: 'Viðburðir', href: '/t/acme/event', icon: 'calendar' as const },
  { label: 'Ruslakarfa', href: '/t/acme/trash', icon: 'trash' as const },
];
const CREATES = [{ type: 'news', label: 'Fréttir', create: 'Ný frétt', icon: 'newspaper' as const }];
const hit = (n: number, title: string | null = `Jól ${n}`) => ({ id: `e${n}`, type: 'news', typeLabel: 'Fréttir', title, status: 'published', href: `/t/acme/news/e${n}`, thumb: null, pictured: true, snippet: null as string | null });
const none = (query: string) => t.search.none.replace('{q}', query);

let container: HTMLDivElement;
let root: Root;
let requests: { url: string; signal: AbortSignal }[];
let recents: { url: string; signal: AbortSignal }[];
let reply: (url: string) => Promise<Response>;
let recentReply: () => Promise<Response>;
const onClosed = vi.fn();

beforeEach(async () => {
  vi.useFakeTimers();
  push.mockClear();
  onClosed.mockClear();
  requests = [];
  recents = [];
  recentReply = async () => Response.json({ hits: [] });
  reply = async () => Response.json({ hits: [hit(1), hit(2, null)] });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const recent = url.endsWith('?recent=1');
      (recent ? recents : requests).push({ url, signal: init.signal! });
      return recent ? recentReply() : reply(url);
    }),
  );
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await open();
});

/** An entry's bar on the page, which registers its actions. */
function Entry({ actions }: { actions: EntryActions | null }) {
  useEntryActions(actions);
  return null;
}
/** The palette opened afresh, over an open entry with these actions, if any. */
async function open(actions?: EntryActions | null) {
  await act(async () =>
    root.render(
      <>
        {actions === undefined ? null : <Entry actions={actions} />}
        <SearchPalette key={Math.random()} tenantSlug="acme" places={PLACES} creates={CREATES} onClosed={onClosed} returnFocus={createRef()} />
      </>,
    ),
  );
}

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
    expect(options()).toEqual(['Fréttir', 'Viðburðir', 'Ruslakarfa', 'Ný frétt']);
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

    // A request on its way is aborted by the next query, and an answer that comes all the same is dropped.
    let hold!: () => void;
    reply = () => new Promise((resolve) => (hold = () => resolve(Response.json({ hits: [hit(3, 'Of seint')] }))));
    await type('jóla');
    await wait(200);
    const late = requests.at(-1)!;
    reply = async () => Response.json({ hits: [hit(4, 'Jólakaka')] });
    await type('jólak');
    expect(late.signal.aborted).toBe(true);
    await wait(200);
    const newest = [`JólakakaFréttir · ${t.entries.statuses.published}`];
    expect(options()).toEqual(newest);
    hold();
    await wait(0);
    expect(options()).toEqual(newest);
    expect(status()).toBe('');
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
    expect(status()).toBe(none('xyz'));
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

  it('offers to make an entry of a type the query names, last, and makes it only when chosen', async () => {
    expect(options()).not.toContain('Ný frétt');
    reply = async () => Response.json({ hits: [hit(1)] });
    await type('frétt');
    await wait(250);
    expect(options()).toEqual(['Fréttir', `Jól 1Fréttir · ${t.entries.statuses.published}`, 'Ný frétt']);
    await press('ArrowUp');
    expect(selected()).toBe('Ný frétt');
    // Pressed twice before the page has drawn the first.
    await act(async () => {
      for (let i = 0; i < 2; i += 1) input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    // The form of a new entry: nothing is made before something is written in it (WR-12).
    expect(push).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/t\/acme\/news\/_new\?n=[0-9a-f]{24}$/));
  });

  it('makes nothing on a quick Enter, before the search has answered or when it finds nothing', async () => {
    reply = async () => Response.json({ hits: [] });
    await type('ný frétt');
    expect(options()).toEqual(['Ný frétt']);
    expect(selected()).toBeUndefined();
    expect(input().hasAttribute('aria-activedescendant')).toBe(false);
    await press('Enter');
    await wait(250);
    expect(status()).toBe(none('ný frétt'));
    await press('Enter');
    expect(push).not.toHaveBeenCalled();
    // Chosen on purpose, its form opens.
    await press('ArrowDown');
    expect(selected()).toBe('Ný frétt');
    await press('Enter');
    expect(push).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/t\/acme\/news\/_new\?n=[0-9a-f]{24}$/));
  });

  it('with nothing typed lists what the editor saved last, then the places, read once', async () => {
    recentReply = async () => Response.json({ hits: [hit(7, 'Skuggaverk')] });
    recents = [];
    await open();
    expect(recents.map((r) => r.url)).toEqual(['/t/acme/search?recent=1']);
    expect([...document.querySelectorAll('.search-group')].map((g) => g.textContent)).toEqual([t.search.recent, t.search.places]);
    expect(selected()).toContain('Skuggaverk');
    await type('xyz');
    expect(options()).toEqual([]);
    await type('');
    expect(options()[0]).toContain('Skuggaverk');
    expect(recents).toHaveLength(1);
    await press('Enter');
    expect(push).toHaveBeenCalledExactlyOnceWith('/t/acme/news/e7');
  });

  it('keeps the row the editor moved to when the last entries arrive after it', async () => {
    let arrive!: () => void;
    recentReply = () => new Promise((resolve) => (arrive = () => resolve(Response.json({ hits: [hit(7)] }))));
    await open();
    await press('ArrowDown');
    expect(selected()).toBe('Viðburðir');
    await act(async () => arrive());
    expect(options()[0]).toContain('Jól 7');
    expect(selected()).toBe('Viðburðir');
  });

  it.each([
    ['refused', async () => new Response('', { status: 500 })],
    ['unreachable', async () => Promise.reject(new Error('network'))],
  ])('shows the places alone, and no error, when the last entries are %s', async (_name, answer) => {
    recentReply = answer;
    await open();
    expect(options()).toEqual(['Fréttir', 'Viðburðir', 'Ruslakarfa']);
    expect(status()).toBe('');
  });

  it('shows the line of a text that was found, with what was asked for marked, whatever its case', async () => {
    reply = async () => Response.json({ hits: [hit(1), { ...hit(2, 'Opnunartími'), snippet: '…við óskum öllum Gleðilegra jóla og þökkum' }] });
    await type('gleðilegra JÓLA');
    await wait(250);
    expect(document.querySelectorAll('.search-snippet')).toHaveLength(1);
    expect(document.querySelector('.search-snippet')!.textContent).toBe('…við óskum öllum Gleðilegra jóla og þökkum');
    expect(document.querySelector('.search-snippet mark')!.textContent).toBe('Gleðilegra jóla');
  });

  it('lists files after the entries, each to its place in the library, and the way to the rest', async () => {
    reply = async () => Response.json({ hits: [hit(1)], more: true, files: [{ id: 'f1', filename: 'jol.pdf', kind: 'document', href: '/t/acme/assets?file=f1' }], moreFiles: true });
    await type('jól & co');
    await wait(250);
    expect(options().slice(1)).toEqual(['jol.pdf', t.search.moreFiles]);
    expect(status()).toBe(t.search.more);
    await press('ArrowDown');
    await press('Enter');
    expect(push).toHaveBeenLastCalledWith('/t/acme/assets?file=f1');
    await press('ArrowDown');
    await press('Enter');
    expect(push).toHaveBeenLastCalledWith(`/t/acme/assets?q=${encodeURIComponent('jól & co')}`);
  });

  it('does not say that nothing was found beside a place that was', async () => {
    reply = async () => Response.json({ hits: [], more: false, files: [], moreFiles: false });
    await type('fréttir');
    await wait(250);
    expect(options()[0]).toBe('Fréttir');
    expect(status()).toBe('');
  });

  describe('the actions of the open entry', () => {
    const ran = vi.fn();
    const actions = (off: string[] = []): EntryActions =>
      Object.fromEntries(Object.keys(t.search.words).map((id) => [id, { available: !off.includes(id), run: () => ran(id, onClosed.mock.calls.length) }])) as EntryActions;
    beforeEach(() => ran.mockClear());

    it('finds one by its other words, and starts it once, after the palette has closed', async () => {
      reply = async () => Response.json({ hits: [] });
      await open(actions());
      expect(options()).not.toContain(t.publish.unpublishMenu);
      await type('fela');
      expect(selected()).toBe(t.publish.unpublishMenu);
      expect(document.querySelector('.search-group')!.textContent).toBe(t.search.actions);
      expect(ran).not.toHaveBeenCalled();
      await press('Enter');
      expect(ran.mock.calls).toEqual([['unpublish', 1]]);
      expect(push).not.toHaveBeenCalled();
    });

    it('starts nothing when what was chosen can no longer be done once the palette has closed', async () => {
      const held = actions();
      await open(held);
      await type('fela');
      onClosed.mockImplementationOnce(() => void (held.unpublish.available = false));
      await press('Enter');
      expect(onClosed).toHaveBeenCalledOnce();
      expect(ran).not.toHaveBeenCalled();
    });

    it('starts nothing when the palette is closed without choosing it', async () => {
      await open(actions());
      await type('eyða');
      await press('Escape');
      expect(onClosed).toHaveBeenCalledOnce();
      expect(ran).not.toHaveBeenCalled();
    });

    it('says where an action is done when no entry is open, and that one is not available now', async () => {
      await open();
      await type('fela');
      expect(status()).toContain(t.search.openFirst.replace('{action}', 'Taka af vef'));
      expect(options()).toEqual([]);
      await open(actions(['unpublish']));
      await type('fela');
      expect(status()).toContain(t.search.notNow.replace('{action}', 'Taka af vef'));
      expect(options()).toEqual([]);
      await press('Enter');
      expect(ran).not.toHaveBeenCalled();
    });

    it('has none for a form with no entry yet', async () => {
      await open(null);
      await type('eyða');
      expect(status()).toContain(t.search.openFirst.replace('{action}', 'Eyða færslu'));
    });
  });
});
