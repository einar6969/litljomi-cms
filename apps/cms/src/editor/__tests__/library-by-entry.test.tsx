// @vitest-environment jsdom
// The library by entry (editor/media/LibraryByEntry.tsx, server/library.ts `loadLibraryByEntry`; MD-05).
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { SupabaseClient } from '@/lib/supabase/types';
import { LIBRARY_PAGE_SIZE, parseLibraryState } from '../media/library-filter';

vi.mock('server-only', () => ({}));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ ensureThumbnailAction: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, scroll: _s, ...rest }: { href: string; children: ReactNode; scroll?: boolean }) => <a href={href} {...rest}>{children}</a> }));

const { LibraryByEntry } = await import('../media/LibraryByEntry');
const { loadLibraryByEntry } = await import('../server/library');
type Entries = Parameters<typeof LibraryByEntry>[0]['entries'];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('loadLibraryByEntry', () => {
  const rows = (entry: string, n: number) => Array.from({ length: n }, (_, i) => ({ entry_id: entry, type: 'news', title: entry, id: `${entry}-${i}`, filename: 'x', thumb_path: null }));
  const load = async (data: unknown[], page = 1) => {
    const calls: unknown[][] = [];
    const chain: Record<string, unknown> = { then: (resolve: (a: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve) };
    for (const m of ['select', 'eq', 'is', 'ilike', 'order', 'range']) chain[m] = (...args: unknown[]) => (calls.push([m, ...args]), chain);
    const client = { from: (table: string) => (calls.push(['from', table]), chain) } as unknown as SupabaseClient;
    const result = await loadLibraryByEntry(client, 'tenant-1', { ...parseLibraryState({ view: 'entries' }), page });
    return { calls, hasMore: result.hasMore, entries: result.entries.map((e) => [e.entryId, e.files.length, e.whole]) };
  };

  it("reads the tenant's uses outside the trash, the entry changed last first, and groups them", async () => {
    const { calls, entries, hasMore } = await load([...rows('a', 2), ...rows('b', 1)]);
    expect(entries).toEqual([['a', 2, true], ['b', 1, true]]);
    expect(hasMore).toBe(false);
    expect(calls).toEqual(expect.arrayContaining([['from', 'asset_use_list'], ['eq', 'tenant_id', 'tenant-1'], ['is', 'archived_at', null], ['range', 0, LIBRARY_PAGE_SIZE]]));
    expect(calls.filter((c) => c[0] === 'order').map((c) => c[1])).toEqual(['entry_updated_at', 'entry_id', 'created_at', 'id']);
  });
  it('leaves an entry the page would cut for the next page, and keeps one that ends with it', async () => {
    expect(await load([...rows('a', 50), ...rows('b', 11)])).toMatchObject({ entries: [['a', 50, true]], hasMore: true });
    expect(await load([...rows('a', 50), ...rows('b', 10), ...rows('c', 1)])).toMatchObject({ entries: [['a', 50, true], ['b', 10, true]], hasMore: true });
  });
  it('shows an entry longer than the page as far as it was read, without a count', async () => {
    expect(await load(rows('a', 61))).toMatchObject({ entries: [['a', 60, false]], hasMore: true });
  });
  it('shows more on every page, also where a long entry is not the first', async () => {
    const all = [...rows('a', 59), ...rows('b', 70), ...rows('c', 3)];
    const page = (n: number) => load(all.slice(0, n * LIBRARY_PAGE_SIZE + 1), n);
    expect(await page(1)).toMatchObject({ entries: [['a', 59, true]], hasMore: true });
    expect(await page(2)).toMatchObject({ entries: [['a', 59, true], ['b', 61, false]], hasMore: true });
    expect(await page(3)).toMatchObject({ entries: [['a', 59, true], ['b', 70, true], ['c', 3, true]], hasMore: false });
  });
});

describe('LibraryByEntry', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });
  const file = (id: string): Entries[number]['files'][number] => ({
    id, href: `?file=${id}`, filename: `${id}.jpg`, mime: 'image/jpeg', kind: 'image', alt: null, width: 8, height: 8, bytes: 9, createdAt: '2026-10-04T12:00:00Z', uploaded: '4. okt. 2026', thumbUrl: 'http://x', usage: null,
  });
  const entries: Entries = [
    { entryId: 'e1', href: '/t/demo/news/e1', title: 'Bollufrétt', typeLabel: 'Frétt', count: 2, files: [file('a'), file('b')] },
    { entryId: 'e2', href: '/t/demo/news/e2', title: null, typeLabel: 'Frétt', count: null, files: [file('a')] },
  ];
  const show = (activeId: string | null) => act(async () => root.render(<LibraryByEntry entries={entries} activeId={activeId} />));

  it('names each section by its entry, a link to it, with its type and count; nothing to tick', async () => {
    await show(null);
    const sections = [...container.querySelectorAll('section')];
    expect(sections.map((s) => document.getElementById(s.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Bollufrétt', t.entries.untitled]);
    expect(sections[0]!.querySelector('h2 a')?.getAttribute('href')).toBe('/t/demo/news/e1');
    expect(sections.map((s) => s.querySelector('.help')?.textContent)).toEqual(['Frétt · 2 skrár', 'Frétt']);
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  });
  it('gives a file used in two entries ids of its own in each', async () => {
    await show(null);
    const ids = [...container.querySelectorAll('[id]')].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const card of container.querySelectorAll('a[data-file-id]'))
      for (const id of card.getAttribute('aria-describedby')!.split(' ')) expect(card.querySelector(`[id="${id}"]`), id).not.toBeNull();
  });
  it('gives the focus to the first card of a file that was open as the page loaded', async () => {
    await show('a');
    await show(null);
    expect(document.activeElement).toBe(container.querySelector('a[data-file-id="a"]'));
  });
  it('gives the focus back to the card that was opened, in its own entry', async () => {
    await show(null);
    const cards = [...container.querySelectorAll<HTMLElement>('a[data-file-id="a"]')];
    for (const opened of [cards[1]!, cards[0]!]) {
      await act(async () => opened.focus());
      await show('a');
      await act(async () => opened.blur());
      await show(null);
      expect(document.activeElement).toBe(opened);
    }
  });
});
