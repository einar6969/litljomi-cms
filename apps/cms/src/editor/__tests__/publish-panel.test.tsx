// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';
import { displayState, type PublicationStatusRow } from '../publish/status';

const reports = vi.hoisted(() => ({ reportUploadRejected: vi.fn(), reportPublishRefused: vi.fn(), reportPageError: vi.fn() }));
vi.mock('../report-friction', () => reports);
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
vi.mock('@/app/(editor)/t/[tenant]/publish-actions', () => ({ requestPublishAction: vi.fn(), requestUnpublishAction: vi.fn() , requestRedeliverAction: vi.fn(), scheduleUnpublishAction: vi.fn(), unscheduleUnpublishAction: vi.fn(), schedulePublishAction: vi.fn(), unschedulePublishAction: vi.fn(), entrySiteLinkAction: vi.fn(async () => null)}));

const { PublishPanel, POLL_MS } = await import('../publish/PublishPanel');
const { FAILURE_BACKOFF_MS, FAST_FROM_MS, FAST_POLL_MS, FAST_UNTIL_MS, SLOW_FROM_MS, SLOW_POLL_MS } = await import('../publish/poll-schedule');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const REQUEST = '00000000-0000-4000-8000-0000000000d1';
const OLD_REQUEST = '00000000-0000-4000-8000-0000000000d0';

const row = (patch: Partial<PublicationStatusRow>): PublicationStatusRow => ({
  request_id: REQUEST,
  latest_request_id: patch.request_id ?? REQUEST,
  latest_action: 'publish',
  tenant_id: '00000000-0000-4000-8000-0000000000f1',
  entry_id: ENTRY,
  action: 'publish',
  status: 'pending',
  error: null,
  requested_at: '2026-11-02T12:00:00Z',
  release_number: null,
  release_status: null,
  omitted: false,
  missing_assets: null,
  site_count: 1,
  sites_notified: 0,
  sites_live_ok: 0,
  sites_not_confirmed: 0,
  retries_exhausted: false,
  live_retrying: false,
  nothing_checked: false,
  sites_check_pending: 0,
  sites_check_unconfirmed: 0,
  ...patch,
});
const live = (patch: Partial<PublicationStatusRow> = {}) =>
  row({ status: 'committed', release_number: 3, release_status: 'delivered', sites_notified: 1, sites_live_ok: 1, ...patch });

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

const stateText = () => container.querySelector('[data-testid="publish-state"]')?.textContent;
const button = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name);
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** "Taka af vef", then "Já, taka af vef": it asks first (Einar, 2026-11-16). */
async function confirmUnpublish() {
  await act(async () => button(t.publish.unpublish)!.click());
  await act(async () => button(t.publish.unpublishConfirmButton)!.click());
}

type PanelProps = Parameters<typeof PublishPanel>[0];
async function renderPanel(props: Partial<PanelProps> & Pick<PanelProps, 'loadStatus'>) {
  const publish = vi.fn<NonNullable<PanelProps['publish']>>(async () => ({ requestId: REQUEST }));
  const unpublish = vi.fn<NonNullable<PanelProps['unpublish']>>(async () => ({ requestId: REQUEST }));
  // By default the published version the panel re-reads is the one the page was rendered with.
  const loadPublishedVersion = async () => props.publishedVersion ?? null;
  await act(async () =>
    root.render(
      <PublishPanel
        entryId={ENTRY}
        version={4}
        initiallyPublished={false}
        fieldLabels={{ title: 'Titill' }}
        publish={publish}
        unpublish={unpublish}
        loadPublishedVersion={loadPublishedVersion}
        {...props}
      />,
    ),
  );
  await advance(0);
  return { publish, unpublish };
}

describe('PublishPanel', () => {
  it('asks before taking an entry off the site; "Hætta við" keeps it there', async () => {
    const loadStatus = vi.fn(async () => live());
    const { unpublish } = await renderPanel({ loadStatus, initiallyPublished: true, publishedVersion: 4 });
    await act(async () => button(t.publish.unpublish)!.click());
    expect(unpublish).not.toHaveBeenCalled();
    const question = container.querySelector('[role="group"]');
    expect(question?.textContent).toContain(t.publish.unpublishConfirm);
    expect(document.activeElement?.textContent).toBe(t.publish.cancel);
    await act(async () => button(t.publish.cancel)!.click());
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(document.activeElement?.textContent).toBe(t.publish.unpublish);
    expect(unpublish).not.toHaveBeenCalled();
    await confirmUnpublish();
    expect(unpublish).toHaveBeenCalledTimes(1);
  });

  it('opens with the status the page read, then keeps reading it until it is final', async () => {
    const loadStatus = vi.fn(async () => live());
    await act(async () =>
      root.render(<PublishPanel entryId={ENTRY} version={4} initiallyPublished publishedVersion={4} fieldLabels={{}} loadStatus={loadStatus} initialStatus={live()} />),
    );
    // Before any read of its own the panel shows the page's state, never "Sæki stöðu…".
    expect(stateText()).toBe(t.publish.live);
    await advance(0);
    expect(loadStatus).toHaveBeenCalledTimes(1);
    expect(stateText()).toBe(t.publish.live);
  });

  it('shows "Ekki birt" for an entry without a request and does not poll', async () => {
    const loadStatus = vi.fn(async () => null);
    await renderPanel({ loadStatus });
    expect(stateText()).toBe(t.publish.none);
    await advance(POLL_MS * 3);
    expect(loadStatus).toHaveBeenCalledTimes(1);
  });

  it('publishes the version the editor last saw, reads at once, then from 2.5 s every 500 ms, and stops when live', async () => {
    const answers = [null, row({}), row({ status: 'committed' }), live({ sites_live_ok: 0 }), live()];
    const loadStatus = vi.fn(async () => answers.shift() ?? live());
    const { publish } = await renderPanel({ loadStatus });

    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    expect(publish).toHaveBeenCalledWith(ENTRY, 4);
    expect(loadStatus).toHaveBeenCalledTimes(2); // the page's first read, then one at once
    expect(stateText()).toBe(t.publish.inProgress);
    expect(button(t.publish.publish)!.disabled).toBe(true);

    // Nothing more before FAST_FROM_MS: the server takes longer than that.
    await advance(FAST_FROM_MS - 1);
    expect(loadStatus).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(loadStatus).toHaveBeenCalledTimes(3);
    expect(stateText()).toBe(t.publish.inProgress);
    await advance(FAST_POLL_MS);
    expect(stateText()).toBe(t.publish.revalidated);
    await advance(FAST_POLL_MS);
    expect(stateText()).toBe('Birt á vef');
    expect(loadStatus).toHaveBeenCalledTimes(5);
    await advance(POLL_MS * 5);
    expect(loadStatus).toHaveBeenCalledTimes(5);
    // Published now: it can be taken down, and published again.
    expect(button(t.publish.unpublish)).toBeDefined();
    expect(button(t.publish.publish)!.disabled).toBe(false);
  });

  it('keeps showing "Í birtingu…" until the view shows the new request, not an older final one', async () => {
    const answers = [live({ request_id: OLD_REQUEST }), live({ request_id: OLD_REQUEST }), live()];
    const loadStatus = vi.fn(async () => answers.shift() ?? live());
    await renderPanel({ loadStatus, initiallyPublished: true });
    expect(stateText()).toBe('Birt á vef');
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    expect(stateText()).toBe(t.publish.inProgress);
    await advance(FAST_FROM_MS);
    expect(stateText()).toBe('Birt á vef');
    expect(loadStatus).toHaveBeenCalledTimes(3);
  });

  it('unpublishes and shows "Tekið af vef" with a detail that does not claim removal from caches', async () => {
    const answers = [live(), row({ action: 'unpublish' }), live({ action: 'unpublish' })];
    const loadStatus = vi.fn(async () => answers.shift() ?? live({ action: 'unpublish' }));
    const { unpublish } = await renderPanel({ loadStatus, initiallyPublished: true });
    await confirmUnpublish();
    await advance(0);
    expect(unpublish).toHaveBeenCalledWith(ENTRY);
    await advance(FAST_FROM_MS);
    expect(stateText()).toBe('Tekið af vef');
    expect(container.querySelector('[data-testid="publish-detail"]')?.textContent).toBe(t.publish.removedDetail);
    expect(button(t.publish.unpublish)).toBeUndefined();
  });

  it('shows "Enginn vefur tengdur" and stops polling when the tenant has no active site (decision 39.3)', async () => {
    const noSite = live({ site_count: 0, sites_notified: 0, sites_live_ok: 0 });
    const answers = [null, row({ site_count: 0 }), noSite];
    const loadStatus = vi.fn(async () => answers.shift() ?? noSite);
    await renderPanel({ loadStatus });
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    expect(stateText()).toBe(t.publish.inProgress);
    await advance(FAST_FROM_MS);
    expect(stateText()).toBe('Enginn vefur tengdur');
    const calls = loadStatus.mock.calls.length;
    await advance(POLL_MS * 5);
    expect(loadStatus).toHaveBeenCalledTimes(calls);
    expect(button(t.publish.publish)!.disabled).toBe(false);
  });

  it('an entry published before its site was connected can be published or taken down while the sweep checks it', async () => {
    const checking = live({ sites_notified: 0, sites_live_ok: 0, sites_not_confirmed: 1, sites_check_pending: 1 });
    const answers = [checking, live()];
    const loadStatus = vi.fn(async () => answers.shift() ?? live());
    await renderPanel({ loadStatus, initiallyPublished: true });
    expect(stateText()).toBe(t.publish.checkPending);
    expect(container.querySelector('[data-testid="publish-detail"]')?.textContent).toBe(t.publish.checkPendingDetail);
    // Nothing of the editor's is on its way: neither button waits for the check.
    expect(button(t.publish.publish)!.disabled).toBe(false);
    expect(button(t.publish.unpublish)!.disabled).toBe(false);
    // The panel follows the check until it is final.
    await advance(POLL_MS);
    expect(stateText()).toBe('Birt á vef');
  });

  // Stage 2b: a later release changed the entry's content (a caption, a referenced entry), and the sweep
  // proves it on the site. Nothing of the editor's is on its way.
  it('an entry whose later content is still being proven can be published or taken down meanwhile, and is followed', async () => {
    const answers = [live({ content_proof: 'pending' }), live()];
    const loadStatus = vi.fn(async () => answers.shift() ?? live());
    await renderPanel({ loadStatus, initiallyPublished: true });
    expect(stateText()).toBe(t.publish.revalidated);
    expect(button(t.publish.publish)!.disabled).toBe(false);
    expect(button(t.publish.unpublish)!.disabled).toBe(false);
    await advance(POLL_MS);
    expect(stateText()).toBe('Birt á vef');
  });

  // The review of #254: the request is decided once its release is delivered, though the sweep still
  // proves a later release's content. A first publish is on the site at once: it can be taken down.
  it('a first publish whose later content is still being proven is published: it can be taken down meanwhile', async () => {
    const onSiteChange = vi.fn();
    const answers: Array<PublicationStatusRow | null> = [null, live({ content_proof: 'pending' }), live({ content_proof: 'pending' }), live()];
    const loadStatus = vi.fn(async () => (answers.length > 0 ? answers.shift()! : live()));
    await renderPanel({ loadStatus, onSiteChange });
    expect(stateText()).toBe(t.publish.none);
    expect(button(t.publish.unpublish)).toBeUndefined();
    await act(async () => button(t.publish.publish)!.click());
    await advance(FAST_FROM_MS);
    expect(stateText()).toBe(t.publish.revalidated);
    expect(button(t.publish.unpublish)!.disabled).toBe(false);
    expect(button(t.publish.publish)!.disabled).toBe(false);
    expect(onSiteChange).toHaveBeenLastCalledWith(true);
    // Still read until proven.
    await advance(FAST_POLL_MS);
    await advance(FAST_POLL_MS);
    expect(stateText()).toBe('Birt á vef');
  });

  it('names the failing fields by their labels', async () => {
    const loadStatus = vi.fn(async () => row({ status: 'failed_validation', error: { code: 'invalid_data', issues: [{ path: ['title'] }] } }));
    await renderPanel({ loadStatus });
    expect(stateText()).toBe('Ekki hægt að birta: Titill');
  });

  it('tells the friction record why its own publish was refused, once; never of a refusal it only finds (SV-10)', async () => {
    reports.reportPublishRefused.mockClear();
    const refusal = { status: 'failed_validation' as const, error: { code: 'invalid_data', issues: [{ code: 'too_big', path: ['title'], message: 'x' }] } };
    const OTHER = '00000000-0000-4000-8000-0000000000d9';
    let shown = row({ request_id: OTHER, ...refusal });
    await renderPanel({ loadStatus: async () => shown });
    expect(stateText()).toContain('Titill');
    expect(reports.reportPublishRefused).not.toHaveBeenCalled();
    shown = row(refusal);
    await act(async () => button(t.publish.publish)!.click());
    await advance(POLL_MS * 3);
    expect(stateText()).toContain('Titill');
    expect(reports.reportPublishRefused.mock.calls).toEqual([['too_long']]);
  });

  // M5-01: a panel opened before the withdrawal still offers it. The refusal changes nothing else.
  it('a repeat unpublish from a stale panel is a plain refusal, and the status stays as it was', async () => {
    const shown = live();
    const before = displayState(shown).label;
    const loadStatus = vi.fn(async () => shown);
    const unpublish = vi.fn(async () => ({ error: 'not_published' as const }));
    await renderPanel({ loadStatus, unpublish, initiallyPublished: true });
    expect(stateText()).toBe(before);

    await confirmUnpublish();
    await advance(0);

    expect(unpublish).toHaveBeenCalledWith(ENTRY);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(t.publish.notPublished);
    expect(stateText()).toBe(before);
  });

  // M5-01: the view skips a superseded repeat, so the panel that sent it never sees its row.
  it('a repeat that ended superseded shows the request the view shows, and does not wait for ever', async () => {
    const REPEAT = '99999999-9999-4999-8999-999999999999';
    const first = live({ action: 'unpublish', request_id: 'fyrsta', sites_live_ok: 0, sites_not_confirmed: 1 });
    const loadStatus = vi.fn(async () => (unpublish.mock.calls.length > 0 ? { ...first, latest_request_id: REPEAT, latest_action: 'unpublish' as const } : live()));
    const unpublish = vi.fn(async () => ({ requestId: REPEAT }));
    await renderPanel({ loadStatus, unpublish, initiallyPublished: true });

    await confirmUnpublish();
    await advance(0);

    expect(stateText()).toBe(displayState(first).label);
    const calls = loadStatus.mock.calls.length;
    await advance(POLL_MS * 2);
    expect(loadStatus.mock.calls.length).toBe(calls);
  });

  it('shows a refused request\'s notice and keeps polling a status it could not read', async () => {
    const loadStatus = vi.fn<() => Promise<PublicationStatusRow | null>>(async () => {
      throw new Error('network');
    });
    const { publish } = await renderPanel({ loadStatus });
    expect(container.querySelector('[role="note"]')?.textContent).toBe(t.publish.statusUnavailable);
    await advance(FAILURE_BACKOFF_MS[0]);
    expect(loadStatus).toHaveBeenCalledTimes(2);

    loadStatus.mockImplementation(async () => null);
    await advance(FAILURE_BACKOFF_MS[1]);
    publish.mockResolvedValueOnce({ error: 'version_conflict' });
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(t.publish.superseded);
    publish.mockRejectedValueOnce(new Error('offline'));
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(t.publish.requestFailed);
  });

  // A10 (probe §14, 10): before the first status read answers, a published entry must not read "Ekki birt".
  it('says it is reading the status, not "Ekki birt", until the first read answers', async () => {
    let answer: (row: PublicationStatusRow | null) => void = () => {};
    const loadStatus = vi.fn(() => new Promise<PublicationStatusRow | null>((resolve) => (answer = resolve)));
    await renderPanel({ loadStatus, initiallyPublished: true, publishedVersion: 4 });
    expect(stateText()).toBe(t.publish.loading);
    expect(stateText()).not.toBe(t.publish.none);
    await act(async () => answer(live()));
    expect(stateText()).toBe('Birt á vef');
  });

  // A10 (probe §14, 11): live, but the draft has moved on since.
  it('does not show "Birt á vef" while the draft has changes that are not published', async () => {
    const loadStatus = vi.fn(async () => live());
    await renderPanel({ loadStatus, initiallyPublished: true, publishedVersion: 3, version: 5 });
    expect(stateText()).toBe(t.publish.changed);
    expect(stateText()).not.toContain('✓');
    expect(container.querySelector('[data-testid="publish-state"]')?.getAttribute('data-tone')).toBe('warning');
    expect(container.querySelector('[data-testid="publish-detail"]')?.textContent).toBe(t.publish.changedDetail);
  });

  it('turns to "Óbirtar breytingar" when an edit is saved after publishing, and back to live once that is published', async () => {
    let shown = live();
    const loadStatus = vi.fn(async () => shown);
    const { publish } = await renderPanel({ loadStatus, initiallyPublished: true, publishedVersion: 4, version: 4 });
    expect(stateText()).toBe('Birt á vef');
    // The autosave saved an edit: version 5.
    await act(async () => root.render(<PublishPanel entryId={ENTRY} version={5} initiallyPublished publishedVersion={4} fieldLabels={{}} publish={publish} loadStatus={loadStatus} />));
    expect(stateText()).toBe(t.publish.changed);
    // Publishing version 5 makes it the published one once its request is live.
    shown = live({ request_id: REQUEST });
    publish.mockResolvedValueOnce({ requestId: REQUEST });
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    expect(publish).toHaveBeenLastCalledWith(ENTRY, 5);
    expect(stateText()).toBe('Birt á vef');
  });

  // Einar's report (2026-12-03): an edit undone (a character typed and deleted) leaves a newer
  // version with the published content. The database decides by content; the panel asks it after
  // each save and goes back to "Birt á vef".
  it('goes back to "Birt á vef" when a save leaves the published content, as the database finds', async () => {
    const loadStatus = vi.fn(async () => live());
    const contents: Record<number, string> = { 5: 'changed', 6: 'published' };
    const loadDraftStatus = vi.fn(async () => {
      const draftVersion = Math.max(...Object.keys(contents).map(Number).filter((v) => v <= current));
      return { draftVersion, status: contents[draftVersion] ?? 'changed' };
    });
    let current = 4;
    const panel = (version: number) => {
      current = version;
      return (
        <PublishPanel
          entryId={ENTRY}
          version={version}
          initiallyPublished
          publishedVersion={4}
          fieldLabels={{}}
          loadStatus={loadStatus}
          loadPublishedVersion={async () => 4}
          loadDraftStatus={loadDraftStatus}
        />
      );
    };
    await act(async () => root.render(panel(4)));
    await advance(0);
    expect(stateText()).toBe('Birt á vef');
    expect(loadDraftStatus).not.toHaveBeenCalled();
    // "e" typed: version 5 differs.
    await act(async () => root.render(panel(5)));
    await advance(0);
    expect(loadDraftStatus).toHaveBeenCalledTimes(1);
    expect(stateText()).toBe(t.publish.changed);
    // "e" deleted: version 6 holds the published content again.
    await act(async () => root.render(panel(6)));
    await advance(0);
    expect(loadDraftStatus).toHaveBeenCalledTimes(2);
    expect(stateText()).toBe('Birt á vef');
    expect(container.querySelector('[data-testid="publish-detail"]')).toBeNull();
    // Asked once per version: rendering version 6 again does not read again.
    await act(async () => root.render(panel(6)));
    await advance(0);
    expect(loadDraftStatus).toHaveBeenCalledTimes(2);
  });

  it('opens at "Birt á vef" when the page found the newer draft to hold the published content', async () => {
    const loadStatus = vi.fn(async () => live());
    const loadDraftStatus = vi.fn(async () => ({ draftVersion: 6, status: 'published' }));
    await renderPanel({ loadStatus, initiallyPublished: true, publishedVersion: 4, version: 6, initiallySameAsPublished: true, loadDraftStatus });
    expect(stateText()).toBe('Birt á vef');
    // The page's read is fresh: the panel does not read it again.
    expect(loadDraftStatus).not.toHaveBeenCalled();
  });

  it('claims nothing from a read of another version, or a read that fails', async () => {
    const loadStatus = vi.fn(async () => live());
    // Another tab has saved version 7 already: the answer is not about version 6.
    const loadDraftStatus = vi.fn<NonNullable<PanelProps['loadDraftStatus']>>(async () => ({ draftVersion: 7, status: 'published' }));
    await renderPanel({ loadStatus, initiallyPublished: true, publishedVersion: 4, version: 6, loadDraftStatus });
    expect(loadDraftStatus).toHaveBeenCalledTimes(1);
    expect(stateText()).toBe(t.publish.changed);
    // A failed read claims nothing either.
    loadDraftStatus.mockRejectedValueOnce(new Error('network'));
    await act(async () =>
      root.render(
        <PublishPanel
          entryId={ENTRY}
          version={8}
          initiallyPublished
          publishedVersion={4}
          fieldLabels={{}}
          loadStatus={loadStatus}
          loadPublishedVersion={async () => 4}
          loadDraftStatus={loadDraftStatus}
        />,
      ),
    );
    await advance(0);
    expect(stateText()).toBe(t.publish.changed);
  });

  // A publish this panel did not send (the page was opened while it was on its way) settles: the
  // published version is read again, never taken from the page as it was rendered (§7.4).
  it('a first publish that settles after the page opened mid-flight shows "Óbirtar breytingar" over later edits', async () => {
    const answers = [row({}), live()];
    const loadStatus = vi.fn(async () => answers.shift() ?? live());
    // The publish carried version 4; the editor has saved version 5 since.
    const loadPublishedVersion = vi.fn(async () => 4);
    await renderPanel({ loadStatus, initiallyPublished: false, publishedVersion: null, version: 5, loadPublishedVersion });
    expect(stateText()).toBe(t.publish.inProgress);
    await advance(POLL_MS);
    expect(loadPublishedVersion).toHaveBeenCalledWith(ENTRY);
    expect(stateText()).toBe(t.publish.changed);
    expect(stateText()).not.toContain('✓');
  });

  it('a re-publish that settles after the page opened mid-flight shows "Birt á vef" once everything is published', async () => {
    const answers = [row({}), live()];
    const loadStatus = vi.fn(async () => answers.shift() ?? live());
    // Rendered while version 3 was the published one; the request on its way carried version 5.
    await renderPanel({ loadStatus, initiallyPublished: true, publishedVersion: 3, version: 5, loadPublishedVersion: async () => 5 });
    expect(stateText()).toBe(t.publish.inProgress);
    await advance(POLL_MS);
    expect(stateText()).toBe('Birt á vef');
  });

  it('a send again that settles leaves the entry published at the version read, with its later edits still unpublished', async () => {
    const onSiteChange = vi.fn();
    const loadStatus = vi.fn(async () => live({ action: 'redeliver', latest_action: 'redeliver' }));
    const loadPublishedVersion = vi.fn(async () => 4);
    await renderPanel({ loadStatus, initiallyPublished: true, publishedVersion: 4, version: 5, loadPublishedVersion, onSiteChange });
    expect(loadPublishedVersion).toHaveBeenCalledWith(ENTRY);
    expect(stateText()).toBe(t.publish.changed);
    expect(button(t.publish.unpublish)).toBeDefined();
    expect(onSiteChange).not.toHaveBeenCalledWith(false);
  });

  it('claims nothing while the published version cannot be read, and reads it again', async () => {
    const loadStatus = vi.fn(async () => live());
    const loadPublishedVersion = vi.fn<(id: string) => Promise<number | null>>(async () => {
      throw new Error('network');
    });
    await renderPanel({ loadStatus, initiallyPublished: true, publishedVersion: null, version: 5, loadPublishedVersion });
    expect(stateText()).toBe(t.publish.loading);
    expect(container.querySelector('[role="note"]')?.textContent).toBe(t.publish.statusUnavailable);
    loadPublishedVersion.mockImplementation(async () => 4);
    // A failed published-version read counts as a failed read: no read at the usual interval.
    const before = loadStatus.mock.calls.length;
    await advance(POLL_MS);
    expect(loadStatus).toHaveBeenCalledTimes(before);
    await advance(FAILURE_BACKOFF_MS[0] - POLL_MS);
    expect(loadStatus).toHaveBeenCalledTimes(before + 1);
    expect(stateText()).toBe(t.publish.changed);
    expect(container.querySelector('[role="note"]')).toBeNull();
    const calls = loadStatus.mock.calls.length;
    await advance(POLL_MS * 3);
    expect(loadStatus).toHaveBeenCalledTimes(calls);
  });

  // A10: a publish refused for an unpublished reference names it by its title.
  it('names a refused reference by the title of the entry it points to', async () => {
    const TARGET = '00000000-0000-4000-8000-0000000000a9';
    const refused = row({
      status: 'failed_validation',
      error: { code: 'invalid_reference', refs: [{ path: '$."related"[1]', kind: 'entry', id: TARGET, reason: 'unpublished' }] },
    });
    const loadTitles = vi.fn(async () => ({ [TARGET]: 'Vorhátíð' }));
    await renderPanel({ loadStatus: async () => refused, loadTitles, fieldLabels: { related: 'Tengd verk' } });
    expect(stateText()).toBe('Ekki hægt að birta: Tengd verk');
    expect(loadTitles).toHaveBeenCalledExactlyOnceWith([TARGET]);
    expect(container.querySelector('[data-testid="publish-lines"]')?.textContent).toBe(`Tengd verk 2: „Vorhátíð“ ${t.publish.reference.unpublished}`);
    expect(container.querySelector('[data-testid="publish-detail"]')?.textContent).toBe(t.publish.reference.detail);
  });

  // H2: „Eyða" asks whether the entry is also taken off the site: it is when it is published, or a
  // request is on its way.
  it('tells the form whether the entry is on the site or on its way there', async () => {
    const onSiteChange = vi.fn();
    const answers: (PublicationStatusRow | null)[] = [null, row({}), live()];
    const loadStatus = vi.fn(async () => (answers.length > 0 ? answers.shift()! : live()));
    await renderPanel({ loadStatus, onSiteChange });
    expect(onSiteChange).toHaveBeenLastCalledWith(false);
    await act(async () => button(t.publish.publish)!.click());
    expect(onSiteChange).toHaveBeenLastCalledWith(true);
    await advance(FAST_FROM_MS);
    expect(stateText()).toBe('Birt á vef');
    expect(onSiteChange).toHaveBeenLastCalledWith(true);
  });

  it('an entry the page read as published is on the site before the first status read', async () => {
    const onSiteChange = vi.fn();
    await renderPanel({ loadStatus: () => new Promise(() => {}), initiallyPublished: true, onSiteChange });
    expect(onSiteChange).toHaveBeenLastCalledWith(true);
  });

  it('cannot publish while the form is in conflict or signed out', async () => {
    await renderPanel({ loadStatus: async () => null, disabled: true });
    expect(button(t.publish.publish)!.disabled).toBe(true);
  });
});

describe('saving before publishing (2026-12-11)', () => {
  type Prepared = Awaited<ReturnType<NonNullable<PanelProps['prepare']>>>;

  it('sends the version the autosave acknowledged, not the one it was rendered with', async () => {
    const release = vi.fn();
    const prepare = vi.fn(async (): Promise<Prepared> => ({ ok: true, version: 7, entryId: ENTRY, release }));
    const loadStatus = vi.fn(async () => null);
    const { publish } = await renderPanel({ loadStatus, version: 4, prepare });
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    expect(prepare).toHaveBeenCalledOnce();
    expect(publish).toHaveBeenCalledExactlyOnceWith(ENTRY, 7);
    expect(release).not.toHaveBeenCalled(); // held until the worker decides
  });

  it('sends nothing when the save before it fails, and the button works again', async () => {
    const prepare = vi.fn(async (): Promise<Prepared> => ({ ok: false }));
    const { publish } = await renderPanel({ loadStatus: vi.fn(async () => null), prepare });
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    expect(publish).not.toHaveBeenCalled();
    expect(button(t.publish.publish)!.disabled).toBe(false);
  });

  it('a second click while it saves sends nothing more, and the button is disabled meanwhile', async () => {
    let answer!: (p: Prepared) => void;
    const release = vi.fn();
    const prepare = vi.fn(() => new Promise<Prepared>((resolve) => (answer = resolve)));
    const { publish } = await renderPanel({ loadStatus: vi.fn(async () => null), prepare });
    const publishButton = button(t.publish.publish)!;
    await act(async () => {
      publishButton.click();
      publishButton.click(); // before React has re-rendered it disabled
    });
    expect(publishButton.disabled).toBe(true);
    await act(async () => answer({ ok: true, version: 5, entryId: ENTRY, release }));
    await advance(0);
    expect(prepare).toHaveBeenCalledOnce();
    expect(publish).toHaveBeenCalledExactlyOnceWith(ENTRY, 5);
  });

  it('leaving the page while it saves sends no request, and ends the hold', async () => {
    let answer!: (p: Prepared) => void;
    const release = vi.fn();
    const prepare = vi.fn(() => new Promise<Prepared>((resolve) => (answer = resolve)));
    const { publish } = await renderPanel({ loadStatus: vi.fn(async () => null), prepare });
    await act(async () => button(t.publish.publish)!.click());
    await act(async () => root.unmount());
    await act(async () => answer({ ok: true, version: 5, entryId: ENTRY, release }));
    expect(publish).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
    root = createRoot(container); // afterEach unmounts again
  });

  it('a refused request ends the hold at once', async () => {
    const release = vi.fn();
    const prepare = vi.fn(async (): Promise<Prepared> => ({ ok: true, version: 5, entryId: ENTRY, release }));
    const { publish } = await renderPanel({ loadStatus: vi.fn(async () => null), prepare });
    publish.mockResolvedValueOnce({ error: 'version_conflict' });
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    expect(release).toHaveBeenCalledOnce();
    expect(container.textContent).toContain(t.publish.superseded);
  });

  it('ends the hold once the worker has decided the request, not before', async () => {
    const release = vi.fn();
    const prepare = vi.fn(async (): Promise<Prepared> => ({ ok: true, version: 5, entryId: ENTRY, release }));
    let shown: PublicationStatusRow | null = null;
    const loadStatus = vi.fn(async () => shown);
    await renderPanel({ loadStatus, prepare });
    await act(async () => button(t.publish.publish)!.click());
    shown = row({ status: 'validating' });
    await advance(FAST_FROM_MS + FAST_POLL_MS); // the first reads after the request
    expect(loadStatus.mock.calls.length).toBeGreaterThan(1);
    expect(release).not.toHaveBeenCalled();
    shown = row({ status: 'committed' });
    await advance(FAST_POLL_MS * 2);
    expect(release).toHaveBeenCalledOnce();
  });
});

// docs/design-system.md, "Motion": "Birt á vef" has a check in the dot's place, which draws
// only when the panel itself saw the entry go live during this visit, never on load.
describe('the live check', () => {
  const check = () => container.querySelector('[data-testid="publish-state"] .dot-check');

  it('stands still on a page opened on a live entry', async () => {
    await renderPanel({ loadStatus: async () => live(), initiallyPublished: true, publishedVersion: 4, initialStatus: live() });
    expect(stateText()).toBe(t.publish.live);
    expect(check()).not.toBeNull();
    expect(check()!.hasAttribute('data-draw')).toBe(false);
    expect(container.querySelector('[data-testid="publish-state"] .dot')).toBeNull();
  });

  it('stands still when the panel\'s own first read finds the entry live', async () => {
    await renderPanel({ loadStatus: async () => live(), initiallyPublished: true, publishedVersion: 4 });
    expect(stateText()).toBe(t.publish.live);
    expect(check()!.hasAttribute('data-draw')).toBe(false);
  });

  it('draws once the panel sees the entry go live, and only then', async () => {
    const answers: (PublicationStatusRow | null)[] = [null, row({}), live()];
    const loadStatus = vi.fn(async () => (answers.length > 0 ? answers.shift()! : live()));
    await renderPanel({ loadStatus });
    expect(check()).toBeNull();
    expect(container.querySelector('[data-testid="publish-state"] .dot')).not.toBeNull();
    await act(async () => button(t.publish.publish)!.click());
    expect(stateText()).toBe(t.publish.inProgress);
    expect(check()).toBeNull();
    await advance(FAST_FROM_MS);
    expect(stateText()).toBe(t.publish.live);
    expect(check()!.hasAttribute('data-draw')).toBe(true);
  });
});

// Phase 5, P1 (docs-1.0:docs/plans/2026-12-04-phase5-plan.md §5): the read schedule.
describe('the read schedule', () => {
  const REQUEST_2 = '00000000-0000-4000-8000-0000000000d2';
  let visibility: DocumentVisibilityState = 'visible';
  beforeEach(() => {
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  });
  afterEach(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });
  const setVisibility = (state: DocumentVisibilityState) =>
    act(async () => {
      visibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
    });

  /** A loadStatus that records when each read began, answering `answer()` at once. */
  function timedLoad(answer: () => PublicationStatusRow | null) {
    const at: number[] = [];
    const loadStatus = vi.fn(async (_entryId: string) => {
      at.push(Date.now());
      return answer();
    });
    return { loadStatus, at };
  }
  const gaps = (at: number[]) => at.slice(1).map((t, i) => t - at[i]!);

  it('after a request: at once, at 2.5 s, every 500 ms until 15 s, every 2 s until 60 s, then every 5 s', async () => {
    let first = true;
    const { loadStatus, at } = timedLoad(() => {
      if (first) {
        first = false;
        return null;
      }
      return row({});
    });
    await renderPanel({ loadStatus });
    at.length = 0;
    const t0 = Date.now();
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    await advance(80_000);
    const since = at.map((t) => t - t0);
    expect(since[0]).toBe(0);
    expect(since[1]).toBe(FAST_FROM_MS);
    gaps(at).forEach((gap, i) => {
      const from = since[i]!;
      if (from === 0) expect(gap).toBe(FAST_FROM_MS);
      else if (from < FAST_UNTIL_MS) expect(gap).toBe(FAST_POLL_MS);
      else if (from < SLOW_FROM_MS) expect(gap).toBe(POLL_MS);
      else expect(gap).toBe(SLOW_POLL_MS);
    });
    // Each phase was reached.
    expect(gaps(at)).toEqual(expect.arrayContaining([FAST_POLL_MS, POLL_MS, SLOW_POLL_MS]));
  });

  it('on a page opened mid-flight: every 2 s for a minute, then every 5 s', async () => {
    const { loadStatus, at } = timedLoad(() => row({}));
    await renderPanel({ loadStatus });
    await advance(80_000);
    const t0 = at[0]!;
    gaps(at).forEach((gap, i) => expect(gap).toBe(at[i]! - t0 < SLOW_FROM_MS ? POLL_MS : SLOW_POLL_MS));
    expect(gaps(at)).toEqual(expect.arrayContaining([POLL_MS, SLOW_POLL_MS]));
  });

  it('never has two reads in flight: the next is scheduled once the last has answered', async () => {
    let inFlight = 0;
    let most = 0;
    const loadStatus = vi.fn(
      () =>
        new Promise<PublicationStatusRow | null>((resolve) => {
          inFlight++;
          most = Math.max(most, inFlight);
          setTimeout(() => {
            inFlight--;
            resolve(row({}));
          }, 1_200);
        }),
    );
    await act(async () =>
      root.render(<PublishPanel entryId={ENTRY} version={4} initiallyPublished={false} fieldLabels={{}} loadStatus={loadStatus} publish={async () => ({ requestId: REQUEST })} />),
    );
    await advance(1_200);
    await act(async () => button(t.publish.publish)!.click());
    // Hidden and shown again while a read is in flight: that adds no second read.
    await setVisibility('hidden');
    await setVisibility('visible');
    await advance(20_000);
    expect(most).toBe(1);
    expect(loadStatus.mock.calls.length).toBeGreaterThan(5);
  });

  it('reads nothing while the tab is hidden, and reads at once when it is shown', async () => {
    let first = true;
    const { loadStatus, at } = timedLoad(() => {
      if (first) {
        first = false;
        return null;
      }
      return row({});
    });
    await renderPanel({ loadStatus });
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    const before = loadStatus.mock.calls.length;
    await setVisibility('hidden');
    await advance(60_000);
    expect(loadStatus).toHaveBeenCalledTimes(before);
    const shownAt = Date.now();
    await setVisibility('visible');
    await advance(0);
    expect(loadStatus).toHaveBeenCalledTimes(before + 1);
    expect(at.at(-1)).toBe(shownAt);
    // And carries on with the schedule from there (past 60 s since the request: every 5 s).
    await advance(SLOW_POLL_MS);
    expect(loadStatus).toHaveBeenCalledTimes(before + 2);
  });

  it('backs off after failed reads (4, 8, 16, then 30 s) and returns to the schedule after one that answers', async () => {
    let failing = true;
    const { loadStatus, at } = timedLoad(() => {
      if (failing) throw new Error('network');
      return row({});
    });
    await renderPanel({ loadStatus });
    await advance(4_000 + 8_000 + 16_000 + 30_000 + 30_000);
    expect(gaps(at)).toEqual([...FAILURE_BACKOFF_MS, FAILURE_BACKOFF_MS.at(-1)]);
    failing = false;
    await advance(30_000);
    const answeredAt = at.at(-1)!;
    await advance(SLOW_POLL_MS);
    // Past a minute since the run began: the regular slow interval, no longer the backoff.
    expect(at.at(-1)! - answeredAt).toBe(SLOW_POLL_MS);
  });

  it('a run that was replaced applies nothing it reads (a request sent while another state is being read)', async () => {
    // The sweep is checking the entry (not final, both buttons usable): the panel keeps reading it.
    const checking = live({ request_id: OLD_REQUEST, sites_notified: 0, sites_live_ok: 0, sites_not_confirmed: 1, sites_check_pending: 1 });
    const pending: Array<(r: PublicationStatusRow | null) => void> = [];
    const loadStatus = vi.fn(() => new Promise<PublicationStatusRow | null>((resolve) => pending.push(resolve)));
    await renderPanel({ loadStatus, initiallyPublished: true, publishedVersion: 4, initialStatus: checking });
    const oldRead = pending.shift()!;
    // A publish while that read is still in flight starts a new run.
    await act(async () => button(t.publish.publish)!.click());
    await advance(0);
    const newRead = pending.shift()!;
    // The old run's read answers late, with something that would settle the new request: not applied.
    await act(async () => oldRead(live()));
    expect(stateText()).toBe(t.publish.inProgress);
    await act(async () => newRead(row({})));
    expect(stateText()).toBe(t.publish.inProgress);
    // Only the new run reads on, on the request schedule.
    await advance(FAST_FROM_MS);
    expect(pending).toHaveLength(1);
    await act(async () => pending.shift()!(live()));
    expect(stateText()).toBe('Birt á vef');
    await advance(SLOW_POLL_MS * 3);
    expect(pending).toHaveLength(0);
  });

  it('publishes again after a publish settled: a new run on the request schedule', async () => {
    let n = 0;
    const { loadStatus, at } = timedLoad(() => (++n <= 1 ? null : n <= 2 ? row({}) : live()));
    await renderPanel({ loadStatus, publishedVersion: 4 });
    await act(async () => button(t.publish.publish)!.click());
    await advance(FAST_FROM_MS);
    expect(stateText()).toBe('Birt á vef');
    n = 1;
    at.length = 0;
    const t1 = Date.now();
    await act(async () => button(t.publish.publish)!.click());
    await advance(FAST_FROM_MS + FAST_POLL_MS * 4);
    expect(at.map((t) => t - t1)).toEqual([0, FAST_FROM_MS]);
    expect(stateText()).toBe('Birt á vef');
  });

  it('stops reading when the panel is gone, and when it is shown another entry', async () => {
    const { loadStatus } = timedLoad(() => row({}));
    await renderPanel({ loadStatus });
    await act(async () =>
      root.render(<PublishPanel entryId={'00000000-0000-4000-8000-0000000000e2'} version={1} initiallyPublished={false} fieldLabels={{}} loadStatus={loadStatus} />),
    );
    await advance(0);
    const forOther = () => loadStatus.mock.calls.filter(([id]) => id !== ENTRY).length;
    const forFirst = () => loadStatus.mock.calls.filter(([id]) => id === ENTRY).length;
    const first = forFirst();
    await advance(POLL_MS * 3);
    expect(forFirst()).toBe(first);
    expect(forOther()).toBeGreaterThan(1);
    // Hidden until the run parks, then gone: showing the tab again reads nothing.
    await setVisibility('hidden');
    await advance(POLL_MS * 2);
    await act(async () => root.render(<></>));
    const all = loadStatus.mock.calls.length;
    await setVisibility('visible');
    await advance(POLL_MS * 3);
    expect(loadStatus).toHaveBeenCalledTimes(all);
  });

  it('a tab hidden from the start reads nothing until it is shown, then reads at once', async () => {
    visibility = 'hidden';
    const { loadStatus } = timedLoad(() => row({}));
    await act(async () =>
      root.render(<PublishPanel entryId={ENTRY} version={4} initiallyPublished={false} fieldLabels={{}} loadStatus={loadStatus} initialStatus={row({})} />),
    );
    await advance(POLL_MS * 10);
    expect(loadStatus).not.toHaveBeenCalled();
    // The page's own read is shown meanwhile, never "Sæki stöðu…".
    expect(stateText()).toBe(t.publish.inProgress);
    await setVisibility('visible');
    await advance(0);
    expect(loadStatus).toHaveBeenCalledTimes(1);
  });

  it('a request answered after the editor left the tab reads nothing until the tab is shown', async () => {
    let first = true;
    const { loadStatus } = timedLoad(() => {
      if (first) {
        first = false;
        return null;
      }
      return live();
    });
    let answer!: (r: { requestId: string }) => void;
    const publish = vi.fn(() => new Promise<{ requestId: string }>((resolve) => (answer = resolve)));
    await renderPanel({ loadStatus, publish });
    await act(async () => button(t.publish.publish)!.click());
    await setVisibility('hidden');
    await act(async () => answer({ requestId: REQUEST }));
    await advance(FAST_UNTIL_MS);
    expect(loadStatus).toHaveBeenCalledTimes(1);
    await setVisibility('visible');
    await advance(0);
    expect(loadStatus).toHaveBeenCalledTimes(2);
    expect(stateText()).toBe('Birt á vef');
  });
});

describe('PublishPanel while a delivery is retried (stage 6)', () => {
  it('can be taken off the site and published again: retries are a state, not a block', async () => {
    const retrying = live({ sites_live_ok: 0, sites_not_confirmed: 1, live_retrying: true });
    await renderPanel({ initiallyPublished: true, publishedVersion: 4, initialStatus: retrying, loadStatus: async () => retrying });
    await advance(0);
    expect(stateText()).toBe(t.publish.notConfirmedRetrying);
    expect((button(t.publish.unpublish) as HTMLButtonElement).disabled).toBe(false);
    expect((button(t.publish.publish) as HTMLButtonElement).disabled).toBe(false);
  });
});
