// @vitest-environment jsdom
// Einar, 2026-12-14: the history panel read „Birt á vef“ over „Færslan hefur ekki verið birt.“ after
// a publish on the page. The history is now read again once this page sees a request settle.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicationStatusRow } from '../publish/status';
import type { RevisionSummary } from '../revisions';

const rows = vi.hoisted(() => ({ status: null as unknown }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ saveDraftAction: vi.fn(), loadDraftAction: vi.fn(), restoreRevisionAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({ registerAssetAction: vi.fn(), updateAssetAction: vi.fn() }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn() , requestRedeliverAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null)}));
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

const { EntryForm } = await import('../form/EntryForm');
const { t } = await import('@/i18n/is');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' };
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const FIELDS = [{ key: 'title', kind: 'text', label: 'Titill', required: true }];
const ROW = {
  request_id: 'q1', latest_request_id: 'q1', status: 'committed', tenant_id: TENANT.id, entry_id: ENTRY, action: 'publish', latest_action: 'publish', error: null,
  requested_at: '2026-12-14T12:00:00Z', release_number: 1, release_status: 'delivered', omitted: false, missing_assets: null, site_count: 1,
  sites_notified: 1, sites_live_ok: 1, sites_not_confirmed: 0, retries_exhausted: false, live_retrying: false, nothing_checked: false,
  sites_check_pending: 0, sites_check_unconfirmed: 0,
} as unknown as PublicationStatusRow;
const READ: RevisionSummary[] = [{ id: 'r1', committedAt: '2026-12-14T12:00:05Z', by: USER, mine: true, current: true }];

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
});

async function render(initialStatus: PublicationStatusRow, loadHistory: () => Promise<RevisionSummary[]>) {
  await act(async () =>
    root.render(<EntryForm tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt' }} initialVersion={1} published initialStatus={initialStatus} loadHistory={loadHistory} />),
  );
  for (let i = 0; i < 5; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
}

describe('the history after a publish on the page', () => {
  it('is read again once a request this page saw on its way has settled', async () => {
    rows.status = ROW;
    const loadHistory = vi.fn(async () => READ);
    await render({ ...ROW, status: 'pending' }, loadHistory);
    expect(loadHistory).toHaveBeenCalledExactlyOnceWith(TENANT.id, ENTRY, USER);
    // The panel shows the list read.
    await act(async () => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${t.entries.bar.history}"]`)!.click());
    expect(document.body.querySelectorAll('[data-testid="revision"]')).toHaveLength(1);
  });

  // Stage 2b: delivered, its later content still being proven by the sweep, the request is decided.
  it('is read again once such a request is delivered, while a later release’s content is still being proven', async () => {
    rows.status = { ...ROW, content_proof: 'pending' };
    const loadHistory = vi.fn(async () => READ);
    await render({ ...ROW, status: 'pending' }, loadHistory);
    expect(loadHistory).toHaveBeenCalledExactlyOnceWith(TENANT.id, ENTRY, USER);
  });

  it('keeps the list it has when the read fails', async () => {
    rows.status = ROW;
    const loadHistory = vi.fn(async () => {
      throw new Error('offline');
    });
    await act(async () =>
      root.render(
        <EntryForm tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt' }} initialVersion={1} published initialStatus={{ ...ROW, status: 'pending' }} revisions={READ} loadHistory={loadHistory} />,
      ),
    );
    for (let i = 0; i < 5; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(loadHistory).toHaveBeenCalledOnce();
    await act(async () => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${t.entries.bar.history}"]`)!.click());
    expect(document.body.querySelectorAll('[data-testid="revision"]')).toHaveLength(1);
  });

  it("the others' names are asked for when the panel opens, not with the page (decision 95)", async () => {
    rows.status = ROW;
    const fetched = vi.fn(async (_url: string) => Response.json({ publishers: [{ id: 'jona', name: 'Jóna Jónsdóttir', litljomi: false }] }));
    vi.stubGlobal('fetch', fetched);
    try {
      await act(async () =>
        root.render(
          <EntryForm tenant={TENANT} userId={USER} entryId={ENTRY} fields={FIELDS} titleKey="title" initialData={{ title: 'Frétt' }} initialVersion={1} published initialStatus={ROW} revisions={[{ ...READ[0]!, by: 'jona', mine: false }]} />,
        ),
      );
      for (let i = 0; i < 3; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
      expect(fetched).not.toHaveBeenCalled();
      await act(async () => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${t.entries.bar.history}"]`)!.click());
      for (let i = 0; i < 3; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
      expect(fetched.mock.calls.map(([url]) => url)).toEqual([`/t/acme/account/publishers?entry=${ENTRY}`]);
      expect(document.body.querySelector('[data-testid="revision-by"]')?.textContent).toBe('Jóna Jónsdóttir');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is not read again for the request the page loaded with, already settled', async () => {
    rows.status = ROW;
    const loadHistory = vi.fn(async () => READ);
    await render(ROW, loadHistory);
    expect(loadHistory).not.toHaveBeenCalled();
  });
});
