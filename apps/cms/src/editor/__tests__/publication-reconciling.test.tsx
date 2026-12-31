// @vitest-environment jsdom
// The review of #254: a publish whose release is delivered is decided, though the sweep still proves
// what a later release gave the entry (`reconciling`). The page's facts follow at once: published,
// at the version sent, so nothing says the visitors see an older version, and the start page offers
// no second „Birta“.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import type { PublicationStatusRow } from '../publish/status';
import type { Publication } from '../publish/use-publication';

vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn() , requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null)}));
vi.mock('@/editor/publish/PreviewButton', () => ({ usePreview: () => ({ busy: false, notice: null, open: vi.fn() }) }));

const { usePublication } = await vi.importActual<typeof import('../publish/use-publication')>('../publish/use-publication');
const { FAST_FROM_MS, FAST_POLL_MS } = await import('../publish/poll-schedule');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const REQUEST = '00000000-0000-4000-8000-0000000000d1';

const delivered = (patch: Partial<PublicationStatusRow> = {}): PublicationStatusRow => ({
  request_id: REQUEST,
  latest_request_id: REQUEST,
  latest_action: 'publish',
  tenant_id: '00000000-0000-4000-8000-0000000000f1',
  entry_id: ENTRY,
  action: 'publish',
  status: 'committed',
  error: null,
  requested_at: '2026-11-02T12:00:00Z',
  release_number: 3,
  release_status: 'delivered',
  omitted: false,
  missing_assets: null,
  site_count: 1,
  sites_notified: 1,
  sites_live_ok: 1,
  sites_not_confirmed: 0,
  retries_exhausted: false,
  live_retrying: false,
  nothing_checked: false,
  sites_check_pending: 0,
  sites_check_unconfirmed: 0,
  ...patch,
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

let facts: Publication | null = null;
function Facts(props: Parameters<typeof usePublication>[0]) {
  facts = usePublication(props);
  return null;
}

describe('a publish decided while the sweep proves a later release’s content', () => {
  it('republished: the entry is published at the version sent, so nothing says the visitors see an older one', async () => {
    const answers: Array<PublicationStatusRow | null> = [delivered({ request_id: '00000000-0000-4000-8000-0000000000d0', latest_request_id: '00000000-0000-4000-8000-0000000000d0' })];
    const loadStatus = vi.fn(async () => (answers.length > 0 ? answers.shift()! : delivered({ content_proof: 'pending' })));
    const publish = vi.fn(async () => ({ requestId: REQUEST }));
    await act(async () =>
      root.render(
        <Facts entryId={ENTRY} version={5} initiallyPublished publishedVersion={3} fieldLabels={{}} publish={publish} loadStatus={loadStatus} loadPublishedVersion={async () => 3} />,
      ),
    );
    await advance(0);
    expect(facts!.changed).toBe(true);
    await act(async () => void facts!.publishNow());
    await advance(FAST_FROM_MS);
    expect(facts!.state?.label).toBe(t.publish.revalidated);
    expect(facts!.published).toBe(true);
    expect(facts!.changed).toBe(false);
    expect(facts!.inFlight).toBe(false);
    // Still read on, until proven.
    const calls = loadStatus.mock.calls.length;
    await advance(FAST_POLL_MS);
    expect(loadStatus.mock.calls.length).toBe(calls + 1);
  });
});

describe('the start page’s actions for a waiting entry', () => {
  const publication = (patch: Partial<Publication>): Publication => ({
    state: null,
    request: null,
    label: '',
    track: undefined,
    check: undefined,
    answering: null,
    titles: {},
    loadFailed: false,
    notice: null,
    published: true,
    changed: false,
    inFlight: false,
    publishing: false,
    redelivering: false,
    publishedVersion: 1,
    loaded: true,
    siteRow: null,
    publishNow: vi.fn(async () => {}),
    question: null,
    confirmQuestion: vi.fn(),
    dismissQuestion: vi.fn(),
    redeliverNow: vi.fn(async () => {}),
    unpublishNow: vi.fn(async () => {}),
    readAgain: vi.fn(),
    ...patch,
  });

  it('say the state, and offer no second „Birta“, once a publish from there is decided and being proven', async () => {
    vi.resetModules();
    const proving = publication({ state: { label: t.publish.revalidated, tone: 'pending', reconciling: true }, label: t.publish.revalidated });
    vi.doMock('@/editor/publish/use-publication', () => ({ usePublication: () => proving }));
    const { PendingActions } = await import('../home/PendingActions');
    await act(async () => root.render(<PendingActions tenantId="t" entryId={ENTRY} href="/x" version={5} publishedVersion={5} />));
    expect(container.querySelector('[role="status"]')?.textContent).toBe(t.publish.revalidated);
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).not.toContain(t.publish.publish);
    vi.doUnmock('@/editor/publish/use-publication');
  });

  it('a delivery committed and retried is a state beside „Birta“ for changes since, not a block (stage 6)', async () => {
    vi.resetModules();
    const retried = publication({ changed: true, inFlight: true, publishing: false, state: { label: t.publish.notConfirmedRetrying, tone: 'pending' }, label: t.publish.notConfirmedRetrying });
    vi.doMock('@/editor/publish/use-publication', () => ({ usePublication: () => retried }));
    const { PendingActions } = await import('../home/PendingActions');
    await act(async () => root.render(<PendingActions tenantId="t" entryId={ENTRY} href="/x" version={5} publishedVersion={4} />));
    expect(container.querySelector('[role="status"]')?.textContent).toBe(t.publish.notConfirmedRetrying);
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toContain(t.publish.publish);
    vi.doUnmock('@/editor/publish/use-publication');
  });

  it('a publish from the row committed and retried: its state, and nothing to press', async () => {
    vi.resetModules();
    const retried = publication({ changed: false, inFlight: true, publishing: false, state: { label: t.publish.notConfirmedRetrying, tone: 'pending' }, label: t.publish.notConfirmedRetrying });
    vi.doMock('@/editor/publish/use-publication', () => ({ usePublication: () => retried }));
    const { PendingActions } = await import('../home/PendingActions');
    await act(async () => root.render(<PendingActions tenantId="t" entryId={ENTRY} href="/x" version={5} publishedVersion={5} />));
    expect(container.querySelector('[role="status"]')?.textContent).toBe(t.publish.notConfirmedRetrying);
    expect(container.querySelectorAll('button')).toHaveLength(0);
    vi.doUnmock('@/editor/publish/use-publication');
  });

  it('WR-17: ask there too when a publish asks first, and the other choice opens the entry at the first place', async () => {
    vi.resetModules();
    const confirmQuestion = vi.fn();
    const asked = publication({
      changed: true,
      confirmQuestion,
      question: { id: 1, version: 5, returnFocus: { current: null }, copied: null, placeholder: { more: 0, places: [{ key: 'body', name: 'Meginmál', itemKeys: [], controlId: 'field-body', count: 2 }] } },
    });
    vi.doMock('@/editor/publish/use-publication', () => ({ usePublication: () => asked }));
    const { PendingActions } = await import('../home/PendingActions');
    await act(async () => root.render(<PendingActions tenantId="t" entryId={ENTRY} href="/t/x/news/abc" version={5} publishedVersion={4} />));
    const dialog = document.querySelector<HTMLElement>('[data-testid="ask-first"]')!;
    expect(dialog.textContent).toContain('Meginmál');
    const open = [...dialog.querySelectorAll('a')].find((a) => a.textContent === t.publish.placeholder.open)!;
    expect(open.getAttribute('href')).toBe('/t/x/news/abc#field-body');
    await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === t.publish.placeholder.confirm)!.click());
    expect(confirmQuestion).toHaveBeenCalledOnce();
    vi.doUnmock('@/editor/publish/use-publication');
  });

  it('still offer „Birta“ for an entry with unpublished changes beside such a check', async () => {
    vi.resetModules();
    const changed = publication({ changed: true, state: { label: t.publish.checkPending, tone: 'pending', reconciling: true }, label: t.publish.checkPending });
    vi.doMock('@/editor/publish/use-publication', () => ({ usePublication: () => changed }));
    const { PendingActions } = await import('../home/PendingActions');
    await act(async () => root.render(<PendingActions tenantId="t" entryId={ENTRY} href="/x" version={5} publishedVersion={4} />));
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toContain(t.publish.publish);
    vi.doUnmock('@/editor/publish/use-publication');
  });
});
