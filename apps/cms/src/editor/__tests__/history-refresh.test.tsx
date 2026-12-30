// @vitest-environment jsdom
// Einar, 2026-12-14: the history panel read „Birt á vef“ over „Færslan hefur ekki verið birt.“ after
// a publish on the page. The history is now read again once this page sees a request committed, and
// once it settles; and the form keeps what was read of it (decision 111).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryCursor, HistoryPage } from '../history';
import type { PublicationStatusRow } from '../publish/status';
import { historyPage, NOT_CONFIRMED, requestRow, version } from './history-fixtures';

const rows = vi.hoisted(() => ({ status: null as unknown }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn() , requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null)}));
vi.mock('@/lib/supabase/browser', () => ({
  createBrowserEditorClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) },
    from: (table: string) => {
      const answer = table === 'publication_status' ? rows.status : table === 'entry_detail' ? { published_draft_version: 1, draft_version: 1, status: 'published' } : null;
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: answer, error: null }) };
      return chain;
    },
  }),
}));
vi.mock('../form/VersionComparison', () => ({ VersionComparison: () => null }));

const { EntryForm } = await import('../form/EntryForm');
const { t } = await import('@/i18n/is');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const FIELDS = [{ key: 'title', kind: 'text', label: 'Titill', required: true }];
const ROW = requestRow('q1');
const READ = historyPage([version('q1', '2026-12-14T12:00:05Z', { actor: USER, published: true, first: true, fields: null })]);
type Load = (tenantId: string, entryId: string, before?: HistoryCursor | null) => Promise<HistoryPage>;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  sessionStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
};
async function render(initialStatus: PublicationStatusRow, loadHistory?: Load, history: HistoryPage | null = null) {
  await act(async () =>
    root.render(<EntryForm schemaVersion={1} tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt' }} initialVersion={1} published initialStatus={initialStatus} loadHistory={loadHistory} history={history} />),
  );
  await settle();
}
const open = () => act(async () => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${t.entries.bar.history}"]`)!.click());
const listed = () => document.body.querySelectorAll('[data-testid="revision"]');
const pill = () => document.body.querySelector('[data-testid="version-state"]')?.textContent;

describe('the history after a publish on the page', () => {
  it('is read again once a request this page saw on its way has settled', async () => {
    rows.status = ROW;
    const loadHistory = vi.fn<Load>(async () => READ);
    await render({ ...ROW, status: 'pending' }, loadHistory);
    expect(loadHistory).toHaveBeenCalledExactlyOnceWith(TENANT.id, ENTRY);
    // The panel shows the list read, under the entry's name.
    await open();
    expect(listed()).toHaveLength(1);
    expect(pill()).toBe(t.editor.history.current);
    expect(document.body.querySelector('dialog .help')?.textContent).toBe('Frétt');
  });

  it('is read at its commit already, so the new version is in it, on its way', async () => {
    rows.status = { ...ROW, ...NOT_CONFIRMED, live_retrying: true };
    const loadHistory = vi.fn<Load>(async () => READ);
    await render({ ...ROW, status: 'pending' }, loadHistory);
    expect(loadHistory).toHaveBeenCalledOnce();
    await open();
    expect(pill()).toBe(t.publish.controls.retrying);
  });

  // Stage 2b: delivered, its later content still being proven by the sweep, the request is decided.
  it('is read again once such a request is delivered, while a later release’s content is still being proven', async () => {
    rows.status = { ...ROW, content_proof: 'pending' };
    const loadHistory = vi.fn<Load>(async () => READ);
    await render({ ...ROW, status: 'pending' }, loadHistory);
    expect(loadHistory).toHaveBeenCalledExactlyOnceWith(TENANT.id, ENTRY);
  });

  it('keeps the list it has when the read fails', async () => {
    rows.status = ROW;
    const loadHistory = vi.fn<Load>(async () => {
      throw new Error('offline');
    });
    await render({ ...ROW, status: 'pending' }, loadHistory, READ);
    expect(loadHistory).toHaveBeenCalledOnce();
    await open();
    expect(listed()).toHaveLength(1);
  });

  it("the others' names are asked for when the panel opens, not with the page, and kept for the next opening (decision 95)", async () => {
    rows.status = ROW;
    const fetched = vi.fn(async (_url: string) => Response.json({ publishers: [{ id: 'jona', name: 'Jóna Jónsdóttir', litljomi: false }], savedBy: null }));
    vi.stubGlobal('fetch', fetched);
    // Besides the page's own signal that the entry is open (here.ts).
    const asked = () => fetched.mock.calls.map(([url]) => url).filter((url) => url !== '/t/acme/here');
    await render(ROW, undefined, historyPage([{ ...READ.items[0]!, actor: 'jona' }]));
    expect(asked()).toEqual([]);
    await open();
    await settle();
    expect(asked()).toEqual([`/t/acme/account/publishers?entry=${ENTRY}`]);
    const by = () => document.body.querySelector('[data-testid="revision-by"]')?.textContent;
    expect(by()).toBe('Jóna Jónsdóttir birti');
    await act(async () => document.body.querySelector<HTMLButtonElement>(`dialog button[aria-label="${t.app.helpDialog.close}"]`)!.click());
    expect(listed()).toHaveLength(0);
    await open();
    expect(by()).toBe('Jóna Jónsdóttir birti');
    expect(asked()).toHaveLength(1);
  });

  it('is not read again for the request the page loaded with, already settled', async () => {
    rows.status = ROW;
    const loadHistory = vi.fn<Load>(async () => READ);
    await render(ROW, loadHistory);
    expect(loadHistory).not.toHaveBeenCalled();
  });

  it('an older page asked for from the panel is kept by the form', async () => {
    rows.status = ROW;
    const next = { at: '2026-12-14T12:00:00.123456+00:00', id: 'q1' };
    const loadHistory = vi.fn<Load>(async () => historyPage([version('q0', '2026-12-10T12:00:00Z', { actor: USER })]));
    await render(ROW, loadHistory, { ...READ, items: [{ ...READ.items[0]!, first: false, fields: ['title'] }], next });
    await open();
    await act(async () => [...document.body.querySelectorAll('button')].find((b) => b.textContent === t.editor.history.older)!.click());
    expect(loadHistory).toHaveBeenCalledExactlyOnceWith(TENANT.id, ENTRY, next);
    expect(listed()).toHaveLength(2);
  });
});

describe('the controls after a refused publication (decision 111.4)', () => {
  const refused = requestRow('q2', { status: 'failed_validation', error: { code: 'invalid', issues: [] } });

  it('on load they show the last committed publication, from the history the page read, and so does its row', async () => {
    rows.status = refused;
    await render(refused, undefined, { ...READ, site: ROW });
    expect(document.body.querySelector('[data-testid="pub-site"] .pub-mark')?.textContent).toBe(t.publish.controls.confirmed);
    await open();
    expect(pill()).toBe(t.editor.history.current);
  });
});
