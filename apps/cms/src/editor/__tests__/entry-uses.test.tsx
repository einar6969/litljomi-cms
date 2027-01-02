// @vitest-environment jsdom
// ST-06: the entries that refer to this one. What the read makes of the database's answer, the card
// under the form, and the line in the questions of „Taka af vef“ and „Eyða færslu“.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { SupabaseClient } from '@/lib/supabase/types';

vi.mock('@/modules/registry', () => ({
  getType: (_tenant: string, type: string) => (type === 'news' ? { label: 'Frétt' } : type === 'home' ? { label: 'Forsíða' } : null),
  getModule: () => ({ structure: [{ type: 'news', label: 'Fréttir' }, { type: 'home', label: 'Forsíða', singleton: true }] }),
}));

// The browser's own client, with which a question reads them again.
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({ rpc }) }));

const { readEntryUses } = await import('../server/entry-uses');
const { EntryUses, UsesLine } = await import('../form/EntryUses');
type EntryUse = NonNullable<Awaited<ReturnType<typeof readEntryUses>>>[number];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = '00000000-0000-4000-8000-0000000000e0';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const u = t.entries.uses;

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
  vi.restoreAllMocks();
  rpc.mockReset();
});

const client = (answer: unknown) => ({ rpc: vi.fn(async () => answer) }) as unknown as SupabaseClient;
const read = (data: unknown, error: { code: string } | null = null) => readEntryUses(client({ data, error }), 'acme', ME);

describe('readEntryUses', () => {
  it('merges the draft and the published version into one row per entry, by title in Icelandic order', async () => {
    const rows = await read([
      { entry_id: id(1), type: 'news', title: 'Þorri', where: 'draft' },
      { entry_id: id(1), type: 'news', title: 'Þorri', where: 'published' },
      { entry_id: id(2), type: 'gone', title: null, where: 'draft' },
      { entry_id: id(3), type: 'news', title: 'Ágúst', where: 'published' },
      { entry_id: id(4), type: 'news', title: 'Bolla', where: 'draft' },
    ]);
    expect(rows?.map((r) => [r.title, r.typeLabel, r.published, r.draft])).toEqual([
      ['Ágúst', 'Frétt', true, false],
      ['Bolla', 'Frétt', false, true],
      ['Þorri', 'Frétt', true, true],
      [null, 'gone', false, true],
    ]);
    expect(rows![0]!.href).toBe(`/t/acme/news/${id(3)}`);
  });

  it.each([null, 'Velkomin til okkar'])('names a single page by its own name, whatever text it holds (%s)', async (title) => {
    const rows = await read([{ entry_id: id(5), type: 'home', title, where: 'draft' }]);
    expect(rows?.map((r) => [r.title, r.typeLabel])).toEqual([['Forsíða', null]]);
    await show(<EntryUses uses={rows} />);
    expect(container.querySelector('li')!.textContent).toBe(`Forsíða${u.draft}`);
  });

  it('leaves out the entry itself', async () => {
    expect(await read([{ entry_id: ME, type: 'news', title: 'Ég', where: 'draft' }])).toEqual([]);
  });

  it('is null, never empty, when the read fails, answers something else or throws', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await read(null, { code: 'P0001' })).toBeNull();
    expect(await read(null)).toBeNull();
    expect(await read([{ entry_id: id(1) }])).toBeNull();
    const thrown = { rpc: async () => Promise.reject(new Error('gone')) } as unknown as SupabaseClient;
    expect(await readEntryUses(thrown, 'acme', ME)).toBeNull();
    expect(said).toHaveBeenCalledTimes(4);
  });
});

const use = (n: number, over: Partial<EntryUse> = {}): EntryUse => ({ entryId: id(n), href: `/t/acme/news/${id(n)}`, title: `Frétt ${n}`, typeLabel: 'Frétt', published: false, draft: true, ...over });
const show = (node: React.ReactNode) => act(async () => root.render(node));

describe('EntryUses', () => {
  it('says which version refers, and nothing of the site', async () => {
    await show(<EntryUses uses={[use(1, { published: true }), use(2), use(3, { title: null, published: true, draft: false })]} />);
    expect(container.querySelector('h2')?.textContent).toBe(u.title);
    const rows = [...container.querySelectorAll('li')].map((li) => li.textContent);
    expect(rows).toEqual([`Frétt 1Frétt${u.published} · ${u.draft}`, `Frétt 2Frétt${u.draft}`, `${t.entries.untitled}Frétt${u.published}`]);
    expect(container.textContent).not.toContain(t.library.usage.live);
  });

  it('shows eight, then all', async () => {
    await show(<EntryUses uses={Array.from({ length: 11 }, (_, i) => use(i + 1))} />);
    expect(container.querySelectorAll('li')).toHaveLength(8);
    const more = container.querySelector('button')!;
    expect(more.textContent).toBe('Sýna allar (11)');
    await act(async () => more.click());
    expect(container.querySelectorAll('li')).toHaveLength(11);
    expect(container.querySelector('button')).toBeNull();
    // The button is gone: the focus is on the first row it brought.
    await act(async () => void (await new Promise((resolve) => requestAnimationFrame(resolve))));
    expect(document.activeElement).toBe(container.querySelectorAll('li a')[8]);
  });

  it('is no card when nothing refers here, and a line when it could not be read', async () => {
    await show(<EntryUses uses={[]} />);
    expect(container.innerHTML).toBe('');
    await show(<EntryUses uses={null} />);
    expect(container.textContent).toBe(u.failed);
    expect(container.querySelector('section')).toBeNull();
  });
});

describe('UsesLine', () => {
  const answer = (rows: unknown, error: unknown = null) => rpc.mockResolvedValueOnce({ data: rows, error });
  const rowsOf = (n: number) => Array.from({ length: n }, (_, i) => ({ entry_id: id(i + 1), type: 'news', title: null, where: 'draft' }));

  it.each([
    [1, '1 færsla vísar í þessa.'],
    [2, '2 færslur vísa í þessa.'],
    [11, '11 færslur vísa í þessa.'],
    [21, '21 færsla vísar í þessa.'],
  ])('counts %i', async (n, words) => {
    answer(rowsOf(n));
    await show(<UsesLine entryId={ME} />);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('entry_uses', { p_entry_id: ME });
    expect(container.textContent).toBe(words);
  });

  it('counts an entry once, whichever of its versions refers here, and never the entry itself', async () => {
    answer([...rowsOf(2), { entry_id: id(1), type: 'news', title: null, where: 'published' }, { entry_id: ME, type: 'news', title: null, where: 'draft' }]);
    await show(<UsesLine entryId={ME} />);
    expect(container.textContent).toBe('2 færslur vísa í þessa.');
  });

  it('says nothing until the answer comes, and then says it politely', async () => {
    let come: (value: unknown) => void = () => undefined;
    rpc.mockReturnValueOnce(new Promise((resolve) => (come = resolve)));
    await show(<UsesLine entryId={ME} />);
    expect(container.textContent).toBe('');
    const region = container.querySelector('[aria-live="polite"]');
    expect(region).not.toBeNull();
    await act(async () => come({ data: rowsOf(1), error: null }));
    expect(region!.textContent).toBe('1 færsla vísar í þessa.');
  });

  it('keeps its room from the start when the page knows of references, and gives it up only when there are none', async () => {
    const region = () => container.querySelector('[aria-live="polite"]')!;
    const cases = [
      { known: true, rows: rowsOf(2), before: true, after: true, text: '2 færslur vísa í þessa.' },
      { known: true, rows: [], before: true, after: false, text: '' },
      { known: true, rows: null, before: true, after: true, text: '' },
      { known: false, rows: rowsOf(2), before: false, after: false, text: '2 færslur vísa í þessa.' },
    ];
    for (const [i, { known, rows, before, after, text }] of cases.entries()) {
      let come: (value: unknown) => void = () => undefined;
      rpc.mockReturnValueOnce(new Promise((resolve) => (come = resolve)));
      await show(<UsesLine key={i} entryId={ME} known={known} />);
      // The old number is never said.
      expect([region().textContent, region().hasAttribute('data-room')], `${i} before`).toEqual(['', before]);
      await act(async () => come({ data: rows, error: null }));
      expect([region().textContent, region().hasAttribute('data-room')], `${i} after`).toEqual([text, after]);
    }
  });

  it('says nothing for none, nor when the read fails, answers something else or throws', async () => {
    const answers = [
      () => answer([]),
      () => answer(null, { code: 'P0001' }),
      () => answer(null),
      () => answer([{ type: 'news' }]),
      () => rpc.mockRejectedValueOnce(new Error('offline')),
    ];
    for (const [i, next] of answers.entries()) {
      next();
      await show(<UsesLine key={i} entryId={ME} />);
      expect(container.textContent).toBe('');
    }
    expect(rpc).toHaveBeenCalledTimes(answers.length);
  });
});
