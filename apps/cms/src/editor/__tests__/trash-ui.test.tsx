// @vitest-environment jsdom
// H2 (docs-1.0:docs/plans/2026-12-03-trash.md section 7): the trash's components with fake actions. The
// trashed entry's page restores; a file's „Eyða" asks first and names where a file in use is used;
// the library deletes several picked files in one call and sums it up; the trash's list restores,
// asks before „Eyða endanlega" in a dialog and says there why the database refused.
import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), ensureThumbnailAction: vi.fn(async () => ({ ok: false, code: 'error' })) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() }) }));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ ensureThumbnailAction: mocks.ensureThumbnailAction }));
// The badges' reads (stage 6): what api.asset_publication answers in the browser.
const badgeReads = vi.hoisted(() => ({ rows: [] as unknown[], calls: 0 }));
vi.mock('@/lib/supabase/browser', () => ({
  createBrowserEditorClient: () => ({ rpc: () => ({ select: async () => (badgeReads.calls++, { data: badgeReads.rows, error: null }) }) }),
}));
vi.mock('@/app/(editor)/t/[tenant]/trash-actions', () => ({
  trashEntryAction: vi.fn(),
  restoreEntryAction: vi.fn(),
  purgeEntryAction: vi.fn(),
  trashAssetsAction: vi.fn(),
  restoreAssetsAction: vi.fn(),
  purgeAssetsAction: vi.fn(),
}));

const { TrashedEntry } = await import('../form/TrashedEntry');
const { TrashAsset } = await import('../media/TrashAsset');
const { LibrarySelect } = await import('../media/LibrarySelect');
const { TrashList } = await import('../trash/TrashList');
type TrashRow = Parameters<typeof TrashList>[0]['rows'][number];
type TrashActions = NonNullable<Parameters<typeof TrashList>[0]['actions']>;
type LibraryFiles = Parameters<typeof LibrarySelect>[0]['files'];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SLUG = 'acme';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const OTHER = '00000000-0000-4000-8000-0000000000e2';
const FILE = '00000000-0000-4000-8000-0000000000a1';
const d = t.trash;
const uses = [
  { entryId: OTHER, href: `/t/${SLUG}/news/${OTHER}`, title: 'Jólafrétt', typeLabel: 'Fréttir', where: 'published' as const },
  { entryId: OTHER, href: `/t/${SLUG}/news/${OTHER}`, title: 'Jólafrétt', typeLabel: 'Fréttir', where: 'draft' as const },
];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = async (element: ReactElement) => act(async () => root.render(element));
// A dialog's question is rendered into document.body, outside the container.
const button = (name: string, within: ParentNode = document.body) => [...within.querySelectorAll('button')].find((b) => b.textContent === name);
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('nothing to click');
  await act(async () => (el as HTMLElement).click());
};
const alert = () => container.querySelector('[role="alert"]');

describe('TrashedEntry', () => {
  it('says the entry is in the trash, and restores it into its page', async () => {
    const restore = vi.fn(async () => ({ ok: true as const, href: `/t/${SLUG}/news/${ENTRY}` }));
    const onRestored = vi.fn();
    await render(<TrashedEntry entryId={ENTRY} restore={restore} onRestored={onRestored} />);
    expect(container.textContent).toContain(d.entry.inTrash);
    await click(button(d.restore));
    expect(restore).toHaveBeenCalledExactlyOnceWith(ENTRY);
    expect(onRestored).toHaveBeenCalledExactlyOnceWith(`/t/${SLUG}/news/${ENTRY}`);
  });

  it.each([
    ['slug_taken', d.entry.slugTaken],
    ['singleton_taken', d.entry.singletonTaken],
    ['auth', t.editor.signedOut],
    ['error', d.failed],
  ] as const)('says why a restore was refused: %s', async (code, text) => {
    const restore = vi.fn(async () => ({ ok: false as const, code }));
    const onRestored = vi.fn();
    await render(<TrashedEntry entryId={ENTRY} restore={restore} onRestored={onRestored} />);
    await click(button(d.restore));
    expect(alert()?.textContent).toBe(text);
    expect(onRestored).not.toHaveBeenCalled();
  });
});

describe('TrashAsset', () => {
  it('asks first, then moves the file to the trash and goes to the library', async () => {
    const trash = vi.fn(async () => ({ ok: true as const, results: [{ id: FILE, result: 'trashed' as const, uses: [] }] }));
    const onTrashed = vi.fn();
    await render(<TrashAsset tenantSlug={SLUG} assetId={FILE} libraryHref={`/t/${SLUG}/assets`} trash={trash} onTrashed={onTrashed} />);
    await click(button(d.delete));
    expect(trash).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="asset-trash-confirm"]')?.textContent).toContain(d.file.confirm);
    await click(button(d.confirmButton));
    expect(trash).toHaveBeenCalledExactlyOnceWith(SLUG, [FILE]);
    expect(onTrashed).toHaveBeenCalledExactlyOnceWith(`/t/${SLUG}/assets`);
  });

  it('refuses a file in use and lists each entry that uses it once, with a link', async () => {
    const trash = vi.fn(async () => ({ ok: true as const, results: [{ id: FILE, result: 'in_use' as const, uses }] }));
    const onTrashed = vi.fn();
    await render(<TrashAsset tenantSlug={SLUG} assetId={FILE} libraryHref={`/t/${SLUG}/assets`} trash={trash} onTrashed={onTrashed} />);
    await click(button(d.delete));
    await click(button(d.confirmButton));
    expect(alert()?.textContent).toContain(d.file.inUse);
    const links = [...alert()!.querySelectorAll('a')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Jólafrétt', `/t/${SLUG}/news/${OTHER}`]]);
    expect(alert()!.textContent).toContain(`Fréttir · ${t.library.usage.live} · ${t.library.usage.draft}`);
    expect(onTrashed).not.toHaveBeenCalled();
  });

  it('says so when it fails or the session is gone', async () => {
    const trash = vi.fn(async () => ({ ok: false as const, code: 'error' as const }));
    await render(<TrashAsset tenantSlug={SLUG} assetId={FILE} libraryHref="/" trash={trash} onTrashed={vi.fn()} />);
    await click(button(d.delete));
    await click(button(d.confirmButton));
    expect(alert()?.textContent).toBe(d.file.failed);
    trash.mockResolvedValueOnce({ ok: false, code: 'auth' } as never);
    await click(button(d.delete));
    await click(button(d.confirmButton));
    expect(alert()?.textContent).toBe(t.editor.signedOut);
  });
});

describe('LibrarySelect', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const files: LibraryFiles = [1, 2, 3].map((n) => ({
    id: id(n),
    href: `/t/${SLUG}/assets?file=${id(n)}`,
    filename: `mynd-${n}.jpg`,
    mime: 'image/jpeg',
    kind: 'image',
    alt: null,
    width: 2048,
    height: 716,
    bytes: 61_952,
    createdAt: '2026-10-04T12:00:00Z',
    uploaded: '4. okt. 2026',
    thumbUrl: `http://127.0.0.1:54321/thumb-${n}`,
    usage: null,
  }));
  const boxes = () => [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  const cards = () => [...container.querySelectorAll('[data-testid="library-grid"] a')];

  it('gives every file a checkbox named by it, and a bar with the count once one is ticked; „Hætta við" unticks them', async () => {
    await render(<LibrarySelect tenantSlug={SLUG} view="grid" files={files} activeId={null} trash={vi.fn()} />);
    expect(boxes().map((b) => b.getAttribute('aria-label'))).toEqual(['Velja mynd-1.jpg', 'Velja mynd-2.jpg', 'Velja mynd-3.jpg']);
    expect(container.querySelector('[data-testid="library-select"]')).toBeNull();
    expect(container.querySelector('.lib-grid.ticking')).toBeNull();
    await click(boxes()[1]);
    expect(container.querySelector('[data-testid="library-select"]')!.textContent).toContain('1 skrá valin');
    expect(container.querySelector('.lib-grid.ticking')).not.toBeNull();
    await click(button(d.cancel));
    expect(boxes().some((b) => b.checked)).toBe(false);
    expect(container.querySelector('[data-testid="library-select"]')).toBeNull();
  });

  it('deletes the picked files in one call after a question, hides those that went and sums it up', async () => {
    const trash = vi.fn(async () => ({
      ok: true as const,
      results: [
        { id: id(1), result: 'trashed' as const, uses: [] },
        { id: id(3), result: 'in_use' as const, uses },
      ],
    }));
    await render(<LibrarySelect tenantSlug={SLUG} view="list" files={files} activeId={null} trash={trash} />);
    await click(boxes()[0]);
    await click(boxes()[2]);
    expect(container.textContent).toContain('2 skrár valdar');
    await click(button(d.delete));
    expect(trash).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="library-trash-confirm"]')?.textContent).toContain('Viltu eyða 2 skrám?');
    await click(button(d.confirmButton));
    expect(trash).toHaveBeenCalledExactlyOnceWith(SLUG, [id(1), id(3)]);
    const summary = container.querySelector('[data-testid="library-trash-summary"]')!;
    expect(summary.textContent).toContain('1 skrá fór í ruslakörfuna.');
    expect(summary.textContent).toContain('mynd-3.jpg er í notkun og henni var ekki eytt:');
    expect(summary.querySelector('a')?.getAttribute('href')).toBe(`/t/${SLUG}/news/${OTHER}`);
    expect(container.textContent).not.toContain('mynd-1.jpg');
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it('in the grid, a picked card is marked and its link still opens the details', async () => {
    await render(<LibrarySelect tenantSlug={SLUG} view="grid" files={files} activeId={null} trash={vi.fn()} />);
    await click(boxes()[1]);
    expect(container.querySelectorAll('li.picked')).toHaveLength(1);
    expect(cards().map((a) => a.getAttribute('href'))).toEqual(files.map((f) => f.href));
  });

  it('a failed call says so and deletes nothing', async () => {
    const trash = vi.fn(async () => ({ ok: false as const, code: 'error' as const }));
    await render(<LibrarySelect tenantSlug={SLUG} view="grid" files={files} activeId={null} trash={trash} />);
    await click(boxes()[0]);
    await click(button(d.delete));
    await click(button(d.confirmButton));
    expect(container.querySelector('[data-testid="library-trash-summary"]')?.textContent).toBe(d.failed);
    expect(cards()).toHaveLength(3);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});


describe('LibrarySelect, stage 6: badges', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const files: LibraryFiles = [1, 2].map((n) => ({
    id: id(n), href: `/t/${SLUG}/assets?file=${id(n)}`, filename: `mynd-${n}.jpg`, mime: 'image/jpeg', kind: 'image', alt: 'x',
    width: 10, height: 10, bytes: 10, createdAt: '2026-10-04T12:00:00Z', uploaded: '4. okt. 2026', thumbUrl: null, usage: null,
  }));
  const row = (n: number, state: 'pending' | 'unconfirmed' | null) => ({ asset_id: id(n), version: 2, tracked: true, state, changed_at: '2026-12-28T09:30:00Z', read_at: null, confirmed_at: null });
  const TENANT = '00000000-0000-4000-8000-0000000000f1';
  const badges = () => [...container.querySelectorAll('[data-testid="file-badge"]')].map((b) => `${b.closest('a')?.getAttribute('data-file-id')?.slice(-1)}:${b.getAttribute('data-badge')}`);

  it('takes over the rows of a newer server read, and none without the automatic releases', async () => {
    badgeReads.rows = [];
    badgeReads.calls = 0;
    await render(<LibrarySelect tenantSlug={SLUG} view="grid" files={files} activeId={null} publication={{ tenantId: TENANT, rows: [] }} />);
    expect(badges()).toEqual([]);
    // The page is read again on the server (a navigation): its rows are taken over at once.
    badgeReads.rows = [row(1, 'pending'), row(2, 'unconfirmed')];
    await render(<LibrarySelect tenantSlug={SLUG} view="grid" files={files} activeId={null} publication={{ tenantId: TENANT, rows: [row(1, 'pending'), row(2, 'unconfirmed')] }} />);
    expect(badges()).toEqual(['1:pending', '2:problem']);
    // One on its way is read again at once.
    expect(badgeReads.calls).toBe(1);
    await render(<LibrarySelect tenantSlug={SLUG} view="grid" files={files} activeId={null} />);
    expect(badges()).toEqual([]);
  });
});

describe('TrashList', () => {
  const rows: TrashRow[] = [
    { kind: 'entry', id: ENTRY, kindLabel: 'Fréttir', fileKind: null, title: null, deleted: 'Eytt í dag af þér', purge: 'Eyðist sjálfkrafa eftir 30 daga', thumbUrl: null },
    { kind: 'asset', id: FILE, kindLabel: 'Mynd', fileKind: 'image', title: 'mynd.jpg', deleted: 'Eytt fyrir 3 dögum', purge: 'Eyðist sjálfkrafa eftir 27 daga', thumbUrl: 'http://127.0.0.1:54321/thumb' },
  ];
  function fakeActions(): { [K in keyof TrashActions]: ReturnType<typeof vi.fn> } {
    return {
      restoreEntry: vi.fn(async () => ({ ok: true, href: `/t/${SLUG}/news/${ENTRY}` })),
      restoreAssets: vi.fn(async () => ({ ok: true, results: [{ id: FILE, result: 'restored' }] })),
      purgeEntry: vi.fn(async () => ({ ok: true, result: 'deleted', uses: [] })),
      purgeAssets: vi.fn(async () => ({ ok: true, results: [{ id: FILE, result: 'deleted', uses: [] }] })),
    };
  }
  const row = (id: string) => container.querySelector<HTMLElement>(`[data-trash-id="${id}"]`)!;
  const show = (actions: ReturnType<typeof fakeActions>) => render(<TrashList tenantSlug={SLUG} rows={rows} actions={actions as unknown as TrashActions} />);

  it('shows each item with its type, title ("Án titils" without one), when it was deleted and the days left', async () => {
    await show(fakeActions());
    expect(row(ENTRY).textContent).toContain(t.entries.untitled);
    expect(row(ENTRY).textContent).toContain('Fréttir · Eytt í dag af þér · Eyðist sjálfkrafa eftir 30 daga');
    expect(row(FILE).textContent).toContain('mynd.jpg');
    expect(row(FILE).querySelector('img')?.getAttribute('src')).toBe('http://127.0.0.1:54321/thumb');
  });

  it('restores an entry and links to its page', async () => {
    const actions = fakeActions();
    await show(actions);
    await click(button(d.restore, row(ENTRY)));
    expect(actions.restoreEntry).toHaveBeenCalledExactlyOnceWith(ENTRY);
    expect(row(ENTRY).querySelector('a')?.getAttribute('href')).toBe(`/t/${SLUG}/news/${ENTRY}`);
    expect(row(ENTRY).textContent).toContain(d.page.restored);
    expect(button(d.restore, row(ENTRY))).toBeUndefined();
  });

  it('restores a file and links to its page', async () => {
    const actions = fakeActions();
    await show(actions);
    await click(button(d.restore, row(FILE)));
    expect(actions.restoreAssets).toHaveBeenCalledExactlyOnceWith(SLUG, [FILE]);
    expect(row(FILE).querySelector('[role="status"] a')?.getAttribute('href')).toBe(`/t/${SLUG}/assets/${FILE}`);
  });

  const dialog = () => document.querySelector<HTMLElement>('[data-testid="trash-purge"]');

  it('„Eyða endanlega" asks first, in a dialog whose „Hætta við" takes the focus, then deletes for good', async () => {
    const actions = fakeActions();
    await show(actions);
    await click(button(d.purge, row(ENTRY)));
    expect(actions.purgeEntry).not.toHaveBeenCalled();
    expect(dialog()?.querySelector('h2')?.textContent).toBe(d.purgeTitle);
    expect(dialog()?.textContent).toContain(d.purgeBody);
    expect(document.activeElement).toBe(button(d.cancel, dialog()!));
    await click(button(d.cancel, dialog()!));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(actions.purgeEntry).not.toHaveBeenCalled();
    await click(button(d.purge, row(ENTRY)));
    await click(button(d.purgeConfirmButton, dialog()!));
    expect(actions.purgeEntry).toHaveBeenCalledExactlyOnceWith(SLUG, ENTRY);
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(row(ENTRY).textContent).toContain(d.page.purged);
    expect(button(d.purge, row(ENTRY))).toBeUndefined();
  });

  it.each([
    ['still_public', d.page.stillPublic],
    ['in_flight', d.page.inFlight],
    ['not_trashed', d.page.gone],
    ['tenant_inactive', d.failed],
  ])('says in the dialog why „Eyða endanlega" was refused: %s', async (result, text) => {
    const actions = fakeActions();
    actions.purgeEntry.mockResolvedValueOnce({ ok: true, result, uses: [] });
    await show(actions);
    await click(button(d.purge, row(ENTRY)));
    await click(button(d.purgeConfirmButton, dialog()!));
    expect(dialog()?.querySelector('h2')?.textContent).toBe(d.page.purgeRefusedTitle);
    expect(dialog()?.querySelector('[role="alert"] p')?.textContent).toBe(text);
    expect(document.activeElement).toBe(button(t.app.helpDialog.close, dialog()!.querySelector('.dlg-acts')!));
    await click(button(t.app.helpDialog.close, dialog()!.querySelector('.dlg-acts')!));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(button(d.restore, row(ENTRY))).toBeDefined();
    expect(row(ENTRY).querySelector('[role="alert"]')).toBeNull();
  });

  it('stays open and locked while the purge runs: Escape and „Hætta við" do nothing', async () => {
    const actions = fakeActions();
    let answer: (value: unknown) => void = () => undefined;
    actions.purgeEntry.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await show(actions);
    await click(button(d.purge, row(ENTRY)));
    await click(button(d.purgeConfirmButton, dialog()!));
    expect(button(d.cancel, dialog()!)?.disabled).toBe(true);
    expect(button(d.deleting, dialog()!)?.disabled).toBe(true);
    await act(async () => {
      dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(dialog()).not.toBeNull();
    await act(async () => answer({ ok: true, result: 'deleted', uses: [] }));
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(row(ENTRY).textContent).toContain(d.page.purged);
  });

  it('a file in use is refused with where it is used, with links, in the same dialog', async () => {
    const actions = fakeActions();
    actions.purgeAssets.mockResolvedValueOnce({ ok: true, results: [{ id: FILE, result: 'in_use', uses }] });
    await show(actions);
    await click(button(d.purge, row(FILE)));
    await click(button(d.purgeConfirmButton, dialog()!));
    const refusal = dialog()!.querySelector('[role="alert"]')!;
    expect(refusal.textContent).toContain(d.page.fileInUse);
    expect(refusal.querySelector('a')?.getAttribute('href')).toBe(`/t/${SLUG}/news/${OTHER}`);
  });

  it('a refused restore says why, and a lost session says so', async () => {
    const actions = fakeActions();
    actions.restoreEntry.mockResolvedValueOnce({ ok: false, code: 'slug_taken' }).mockResolvedValueOnce({ ok: false, code: 'auth' });
    await show(actions);
    await click(button(d.restore, row(ENTRY)));
    expect(row(ENTRY).querySelector('[role="alert"]')?.textContent).toBe(d.entry.slugTaken);
    await click(button(d.restore, row(ENTRY)));
    expect(row(ENTRY).querySelector('[role="alert"]')?.textContent).toBe(t.editor.signedOut);
  });
});
