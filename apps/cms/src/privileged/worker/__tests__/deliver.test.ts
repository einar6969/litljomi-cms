// Which entries a delivered release live-checks, and how (plan Task 21, decision 35; spec §7.1, §7.4).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModuleManifest, SiteEntry } from '@litljomi/cms-schema';
import type { Bundle, BundleEntry } from '@litljomi/cms-sdk';
import type { SupabaseClient } from '../../../lib/supabase/types';
import { entryMarker, html, releaseMeta, startFakeSite, type FakeSite } from './fake-site';

const mocks = vi.hoisted(() => ({
  alert: vi.fn(async (_event: string, _details: Record<string, unknown>) => {}),
  module: { current: undefined as unknown },
  // Phase 5, P2: deliverTenant's build, replaced per test (the real one otherwise).
  buildRelease: undefined as undefined | ((tenantId: string, options: Record<string, unknown>) => Promise<unknown>),
}));
vi.mock('../build-release', async (importOriginal) => {
  const real = await importOriginal<typeof import('../build-release')>();
  return {
    ...real,
    buildRelease: (tenantId: string, options: Record<string, unknown>) =>
      mocks.buildRelease ? mocks.buildRelease(tenantId, options) : real.buildRelease(tenantId, options as never),
  };
});
vi.mock('../alerts', () => ({ alert: (event: string, details: Record<string, unknown>) => mocks.alert(event, details) }));
vi.mock('@/modules/registry', () => ({ getModule: (slug: string) => (slug === 'prufa' ? mocks.module.current : undefined) }));

const {
  FOLLOW_ON_MIN_REMAINING_MS,
  FRESH_MAX_RESENDS,
  MAX_FOLLOW_ON_BUILDS,
  bounded,
  once,
  clockOf,
  confirmRelease,
  confirmSite,
  confirmWithdrawals,
  deliverTenant,
  followOnBuilds,
  liveTargets,
  markWithdrawalAlerted,
  releaseView,
} = await import('../deliver');
const { releaseEntries } = await import('../bundles');
type DeliveredRelease = import('../deliver').DeliveredRelease;
type StoredWithdrawal = import('../deliver').StoredWithdrawal;
type WithdrawalState = import('../deliver').WithdrawalState;
type LiveTarget = import('../deliver').LiveTarget;
type WorkerSite = import('../deliver').WorkerSite;

const MEDIA = 'https://media.example/storage/v1/object/public/media-public/';
const E1 = '11111111-1111-4111-8111-111111111111';
const E2 = '22222222-2222-4222-8222-222222222222';
const E3 = '33333333-3333-4333-8333-333333333333';
const E4 = '44444444-4444-4444-8444-444444444444';

const entry = (id: string, slug: string, sortAt: string | null, data: Record<string, unknown> = {}): BundleEntry => ({
  id,
  revisionId: 'r-' + id,
  contentHash: 'h-' + id,
  slug,
  title: slug,
  sortAt,
  firstPublishedAt: '2026-01-01T00:00:00.000Z',
  lastPublishedAt: '2026-01-01T00:00:00.000Z',
  schemaVersion: 1,
  data,
});
const bundle = (release: number, entries: BundleEntry[]): Bundle => ({ format: 1, tenant: 'prufa', release, generatedAt: 'x', entries: { news: entries } });

const seen: Array<{ e: SiteEntry; release: string[]; previous: string[] | null }> = [];
const module = {
  tenant: 'prufa',
  types: [{ name: 'news', orderBy: 'date' }],
  site: {
    news: {
      path: (e: SiteEntry) => `/n/${e.slug}`,
      checks(e: SiteEntry, release: { entries(t: string): SiteEntry[] }, previous: { entries(t: string): SiteEntry[] } | null) {
        seen.push({ e, release: release.entries('news').map((x) => x.id), previous: previous?.entries('news').map((x) => x.id) ?? null });
        const expect = release.entries('news').some((x) => x.id === e.id) ? 'present' : 'absent';
        return [
          { path: `/n/${e.slug}`, expect },
          { path: '/n', expect },
        ];
      },
    },
  },
} as unknown as ModuleManifest;
mocks.module.current = module;

describe('releaseView', () => {
  it('lists a type’s entries by sortAt descending, entries without one last', () => {
    const view = releaseView(bundle(2, [entry(E1, 'a', '2026-01-01T00:00:00.000Z'), entry(E2, 'b', null), entry(E3, 'c', '2026-02-01T00:00:00.000Z')]));
    expect(view.entries('news').map((e) => e.id)).toEqual([E3, E1, E2]);
    expect(view.entries('other')).toEqual([]);
    expect(view.entries('news')[0]).toEqual({ id: E3, type: 'news', slug: 'c', sortAt: '2026-02-01T00:00:00.000Z' });
  });

  it('lists a manually ordered type (A12) in the bundle\'s order, which is the editors\' order', () => {
    const view = releaseView(bundle(2, [entry(E1, 'a', '2026-01-01T00:00:00.000Z'), entry(E2, 'b', null), entry(E3, 'c', '2026-02-01T00:00:00.000Z')]), new Set(['news']));
    expect(view.entries('news').map((e) => e.id)).toEqual([E1, E2, E3]);
    expect(view.entries('other')).toEqual([]);
  });

  it('the module\'s checks see a manually ordered type in the bundle\'s order', () => {
    seen.length = 0;
    const manual = { ...module, types: [{ name: 'news', orderBy: 'manual' }] } as unknown as ModuleManifest;
    const current = bundle(3, [entry(E2, 'b', null), entry(E1, 'a', '2026-03-01T00:00:00.000Z')]);
    const previous = bundle(2, [entry(E3, 'c', null), entry(E2, 'b', '2026-02-01T00:00:00.000Z')]);
    liveTargets(manual, { bundle: current, previousBundle: previous, requests: [{ id: 'q1', entryId: E1, action: 'publish', wasDelivered: true }] }, MEDIA);
    expect(seen[0]).toMatchObject({ release: [E2, E1], previous: [E3, E2] });
  });
});

describe('liveTargets', () => {
  const image = { url: `${MEDIA}prufa/${E4}/a.jpg`, alt: 'x' };
  const current = bundle(3, [entry(E1, 'a', '2026-03-01T00:00:00.000Z', { image, body: [{ src: `${MEDIA}prufa/x/b.png` }, 'https://other.example/c.jpg'] })]);
  const previous = bundle(2, [entry(E2, 'b', '2026-02-01T00:00:00.000Z'), entry(E3, 'c', null)]);

  it('a published entry: present checks against this release, its new hash, its own path and its media URLs', () => {
    seen.length = 0;
    const [t] = liveTargets(module, { bundle: current, previousBundle: previous, requests: [{ id: 'q1', entryId: E1, action: 'publish', wasDelivered: true }] }, MEDIA);
    expect(t).toEqual({
      entryId: E1,
      requestIds: ['q1'],
      failure: null,
      checks: [
        { path: '/n/a', expect: 'present' },
        { path: '/n', expect: 'present' },
      ],
      ownPath: '/n/a',
      contentHash: 'h-' + E1,
      mediaUrls: [`${MEDIA}prufa/${E4}/a.jpg`, `${MEDIA}prufa/x/b.png`],
    });
    expect(seen[0]).toMatchObject({ release: [E1], previous: [E2, E3] });
  });

  it('an unpublished entry: absent checks computed from the previous release’s record, no hash', () => {
    const [t] = liveTargets(module, { bundle: current, previousBundle: previous, requests: [{ id: 'q2', entryId: E2, action: 'unpublish', wasDelivered: true }] }, MEDIA);
    expect(t).toMatchObject({
      entryId: E2,
      failure: null,
      checks: [
        { path: '/n/b', expect: 'absent' },
        { path: '/n', expect: 'absent' },
      ],
      ownPath: '/n/b',
      contentHash: null,
      mediaUrls: [],
    });
  });

  it('a published entry left out of the release (omitted) is delivery failed, never checked as present', () => {
    const [t] = liveTargets(module, { bundle: current, previousBundle: previous, requests: [{ id: 'q3', entryId: E3, action: 'publish', wasDelivered: true }] }, MEDIA);
    expect(t).toMatchObject({ entryId: E3, failure: 'delivery_failed', checks: [] });
  });

  it('a send again is proven as a publish is: present with the hash it has, or delivery failed when left out', () => {
    const targets = liveTargets(
      module,
      {
        bundle: current,
        previousBundle: previous,
        requests: [
          { id: 'q1', entryId: E1, action: 'redeliver', wasDelivered: true },
          { id: 'q3', entryId: E3, action: 'redeliver', wasDelivered: true },
        ],
      },
      MEDIA,
    );
    expect(targets[0]).toMatchObject({ entryId: E1, failure: null, checks: [{ path: '/n/a', expect: 'present' }, { path: '/n', expect: 'present' }], contentHash: 'h-' + E1 });
    expect(targets[0]!.mediaUrls).toHaveLength(2);
    expect(targets.map((t) => t.withdrawal)).toEqual([undefined, undefined]);
    expect(targets[1]).toMatchObject({ entryId: E3, failure: 'delivery_failed', checks: [] });
  });

  it('a send again and a later unpublish in one build: the withdrawal is what is proven', () => {
    const requests = (entryId: string) => [
      { id: 'q1', entryId, action: 'redeliver' as const, wasDelivered: true },
      { id: 'q2', entryId, action: 'unpublish' as const, wasDelivered: true },
    ];
    const [gone] = liveTargets(module, { bundle: current, previousBundle: previous, requests: requests(E2) }, MEDIA);
    expect(gone).toMatchObject({ failure: null, withdrawal: true, checks: [{ path: '/n/b', expect: 'absent' }, { path: '/n', expect: 'absent' }], contentHash: null });
    const [still] = liveTargets(module, { bundle: current, previousBundle: previous, requests: requests(E1) }, MEDIA);
    expect(still).toMatchObject({ failure: 'still_published', checks: [] });
  });

  it('an unpublished entry that no delivered release contained has nothing to check', () => {
    const [t] = liveTargets(module, { bundle: current, previousBundle: null, requests: [{ id: 'q4', entryId: E4, action: 'unpublish', wasDelivered: false }] }, MEDIA);
    expect(t).toMatchObject({ entryId: E4, failure: null, checks: [], mediaUrls: [] });
  });

  // M5-01: a site may hold it (an older release, a failed release whose pointer was written), and
  // neither bundle says where to look, so it is never confirmed with nothing checked.
  it('an unpublished entry a site may hold, with no record to check, is a failure, never confirmed', () => {
    const [t] = liveTargets(module, { bundle: current, previousBundle: previous, requests: [{ id: 'q4', entryId: E4, action: 'unpublish', wasDelivered: true }] }, MEDIA);
    expect(t).toMatchObject({ entryId: E4, failure: 'withdrawal_unchecked', checks: [], withdrawal: true });
  });

  it('a publish and an unpublish coalesced into one build, a site having held the entry before: the same failure', () => {
    const [t] = liveTargets(
      module,
      {
        bundle: current,
        previousBundle: previous,
        requests: [
          { id: 'q4a', entryId: E4, action: 'publish', wasDelivered: true },
          { id: 'q4b', entryId: E4, action: 'unpublish', wasDelivered: true },
        ],
      },
      MEDIA,
    );
    expect(t).toMatchObject({ entryId: E4, requestIds: ['q4a', 'q4b'], failure: 'withdrawal_unchecked', checks: [], withdrawal: true });
  });

  it('a publish and an unpublish coalesced into one build, no site ever having held the entry: nothing to check', () => {
    const [t] = liveTargets(
      module,
      {
        bundle: current,
        previousBundle: previous,
        requests: [
          { id: 'q4a', entryId: E4, action: 'publish', wasDelivered: false },
          { id: 'q4b', entryId: E4, action: 'unpublish', wasDelivered: false },
        ],
      },
      MEDIA,
    );
    expect(t).toMatchObject({ entryId: E4, failure: null, checks: [], withdrawal: true });
  });

  it('a request that does not say whether a site held the entry fails closed', () => {
    const [t] = liveTargets(module, { bundle: current, previousBundle: previous, requests: [{ id: 'q4', entryId: E4, action: 'unpublish' } as never] }, MEDIA);
    expect(t).toMatchObject({ failure: 'withdrawal_unchecked' });
  });

  it('one target per entry; the release’s content decides (a publish then an unpublish of the same entry)', () => {
    const targets = liveTargets(
      module,
      {
        bundle: current,
        previousBundle: previous,
        requests: [
          { id: 'q5', entryId: E2, action: 'publish', wasDelivered: true },
          { id: 'q6', entryId: E2, action: 'unpublish', wasDelivered: true },
          { id: 'q7', entryId: E1, action: 'publish', wasDelivered: true },
        ],
      },
      MEDIA,
    );
    expect(targets.map((t) => [t.entryId, t.requestIds, t.failure, t.checks[0]?.expect])).toEqual([
      [E2, ['q5', 'q6'], null, 'absent'],
      [E1, ['q7'], null, 'present'],
    ]);
  });

  // Security fix, Thread A: an older publish committed after the withdrawal puts the entry back in
  // the release; its present checks would pass, and the unpublish would show removed.
  it('an entry still in the release after an unpublish (its last request) is a failure, never checked', () => {
    const [t] = liveTargets(
      module,
      {
        bundle: current,
        previousBundle: previous,
        requests: [
          { id: 'q10', entryId: E1, action: 'publish', wasDelivered: true },
          { id: 'q11', entryId: E1, action: 'unpublish', wasDelivered: true },
        ],
      },
      MEDIA,
    );
    expect(t).toMatchObject({ entryId: E1, requestIds: ['q10', 'q11'], failure: 'still_published', checks: [], contentHash: null, mediaUrls: [] });
    const [only] = liveTargets(module, { bundle: current, previousBundle: previous, requests: [{ id: 'q12', entryId: E1, action: 'unpublish', wasDelivered: true }] }, MEDIA);
    expect(only).toMatchObject({ failure: 'still_published', checks: [] });
  });

  it('a type without site pages has no checks, but its media is still checked; nothing on a page is (A7)', () => {
    const other = bundle(3, []);
    other.entries['page'] = [{ ...entry(E1, 'a', null, { image }) }];
    const [t] = liveTargets(module, { bundle: other, previousBundle: null, requests: [{ id: 'q8', entryId: E1, action: 'publish', wasDelivered: true }] }, MEDIA);
    expect(t).toMatchObject({ failure: null, checks: [], ownPath: null, mediaUrls: [image.url], contentHash: 'h-' + E1, nothingChecked: true });
  });

  // A7: content with no page of its own (a staff list, a singleton shown on shared pages).
  describe('a type without its own path', () => {
    const shared = {
      types: [],
      site: {
        ...module.site,
        person: {
          checks(e: SiteEntry, release: { entries(t: string): SiteEntry[] }) {
            return [{ path: '/folk', expect: release.entries('person').some((x) => x.id === e.id) ? 'present' : 'absent' }];
          },
        },
        quiet: { checks: () => [] },
      },
    } as unknown as ModuleManifest;
    const people = (release: number, entries: BundleEntry[]): Bundle => ({ ...bundle(release, []), entries: { person: entries } });
    const person = { ...entry(E1, 'x', null), slug: null };

    it('a publish: the module’s checks on the shared page, and no own path, so nothing is held to 404', () => {
      const [t] = liveTargets(shared, { bundle: people(3, [person]), previousBundle: null, requests: [{ id: 'p1', entryId: E1, action: 'publish', wasDelivered: true }] }, MEDIA);
      expect(t).toEqual({
        entryId: E1,
        requestIds: ['p1'],
        failure: null,
        checks: [{ path: '/folk', expect: 'present' }],
        ownPath: null,
        contentHash: 'h-' + E1,
        mediaUrls: [],
      });
    });

    it('an unpublish: absent on the shared page, from the previous release’s record', () => {
      const [t] = liveTargets(shared, { bundle: people(4, []), previousBundle: people(3, [person]), requests: [{ id: 'p2', entryId: E1, action: 'unpublish', wasDelivered: true }] }, MEDIA);
      expect(t).toMatchObject({ failure: null, checks: [{ path: '/folk', expect: 'absent' }], ownPath: null, withdrawal: true });
      expect(t).not.toHaveProperty('nothingChecked');
    });

    it('a type whose checks are empty has nothing checked, for a publish and for an unpublish', () => {
      const quiet = { ...person, id: E2 };
      const q = (release: number, entries: BundleEntry[]): Bundle => ({ ...bundle(release, []), entries: { quiet: entries } });
      const [published] = liveTargets(shared, { bundle: q(3, [quiet]), previousBundle: null, requests: [{ id: 'p3', entryId: E2, action: 'publish', wasDelivered: true }] }, MEDIA);
      expect(published).toMatchObject({ failure: null, checks: [], nothingChecked: true });
      const [withdrawn] = liveTargets(shared, { bundle: q(4, []), previousBundle: q(3, [quiet]), requests: [{ id: 'p4', entryId: E2, action: 'unpublish', wasDelivered: true }] }, MEDIA);
      expect(withdrawn).toMatchObject({ failure: null, checks: [], nothingChecked: true, withdrawal: true });
    });

    it('an unpublish of a type without site pages has nothing checked too', () => {
      const other = bundle(2, []);
      other.entries['page'] = [entry(E3, 'c', null)];
      const [t] = liveTargets(shared, { bundle: bundle(3, []), previousBundle: other, requests: [{ id: 'p5', entryId: E3, action: 'unpublish', wasDelivered: true }] }, MEDIA);
      expect(t).toMatchObject({ failure: null, checks: [], nothingChecked: true, withdrawal: true });
    });

    it('nothing to check because no site ever held the entry is not "nothing checked": there was nothing to withdraw', () => {
      const [t] = liveTargets(shared, { bundle: people(3, []), previousBundle: null, requests: [{ id: 'p6', entryId: E4, action: 'unpublish', wasDelivered: false }] }, MEDIA);
      expect(t).toMatchObject({ failure: null, checks: [] });
      expect(t).not.toHaveProperty('nothingChecked');
    });

    it('a failure is never "nothing checked"', () => {
      const [t] = liveTargets(shared, { bundle: people(3, []), previousBundle: null, requests: [{ id: 'p7', entryId: E1, action: 'publish', wasDelivered: true }] }, MEDIA);
      expect(t).toMatchObject({ failure: 'delivery_failed' });
      expect(t).not.toHaveProperty('nothingChecked');
    });
  });

  it('a module whose checks throw gives a failure, not an exception', () => {
    const broken = { types: [], site: { news: { path: () => '/x', checks: () => { throw new Error('boom'); } } } } as unknown as ModuleManifest;
    const [t] = liveTargets(broken, { bundle: current, previousBundle: null, requests: [{ id: 'q9', entryId: E1, action: 'publish', wasDelivered: true }] }, MEDIA);
    expect(t).toMatchObject({ failure: 'checks_failed', checks: [] });
  });
});

// Task 21 security r1, Minor: the targets of one delivery to a site share its page fetches.
describe('confirmSite', () => {
  it('fetches a page shared by several targets once per round', async () => {
    const site = await startFakeSite();
    try {
      site.pages.set('/api/revalidate', { status: 200 });
      site.handler = async (req) => {
        if (req.method === 'GET') await new Promise((r) => setTimeout(r, 30));
        return undefined;
      };
      site.pages.set('/n', { status: 200, html: entryMarker(E1, 'h1') + entryMarker(E2, 'h2') + entryMarker(E3, 'h3') });
      const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
      const db = {
        rpc: async (fn: string, args: Record<string, unknown>) => {
          calls.push({ fn, args });
          return { data: null, error: null };
        },
      } as unknown as SupabaseClient;
      const target = (id: string, hash: string): LiveTarget => ({ entryId: id, requestIds: ['r-' + id], failure: null, checks: [{ path: '/n', expect: 'present' }], ownPath: '/n/x', contentHash: hash, mediaUrls: [] });
      const release: DeliveredRelease = { tenantId: 't', tenantSlug: 'prufa', releaseId: 'rel', number: 2, bundle: bundle(2, []), previousBundle: null, requests: [] };
      const outcome = await confirmSite(
        db,
        release,
        { id: 's', base_url: site.origin, revalidate_url: `${site.origin}/api/revalidate`, webhook_secrets: ['leyndo'] },
        [target(E1, 'h1'), target(E2, 'h2'), target(E3, 'h3')],
        { pollMs: 20, timeoutMs: 1_000 },
      );
      expect(outcome).toBe('ok');
      expect(site.hits('/n')).toBe(1);
      expect(calls.filter((c) => c.fn === 'worker_record_delivery').at(-1)?.args).toMatchObject({ p_live_status: 'ok' });
    } finally {
      await site.close();
    }
  });
});

// Task 21 quality r1, Minor 1: the branches of confirmSite's failure paths.
describe('confirmSite: failures', () => {
  let site: FakeSite;
  const recorded: Array<Record<string, unknown>> = [];
  /** What api.worker_record_delivery answers: the delivery's schedule after the call (M3-02). */
  let schedule: unknown = [{ notify_attempts: 1, next_attempt_at: '2026-11-03T12:01:00.000Z', retries_exhausted: false }];
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'worker_record_delivery') recorded.push(args);
      return { data: fn === 'worker_record_delivery' ? schedule : null, error: null };
    },
  } as unknown as SupabaseClient;
  /** A fake clock: 2026-11-03 12:00 UTC. */
  const clock = { now: () => Date.UTC(2026, 10, 3, 12, 0, 0) };
  const release: DeliveredRelease = { tenantId: 't', tenantSlug: 'prufa', releaseId: 'rel', number: 2, bundle: bundle(2, []), previousBundle: null, requests: [] };
  const workerSite = (secrets = ['leyndo']): WorkerSite => ({ id: 's', base_url: site.origin, revalidate_url: `${site.origin}/api/revalidate`, webhook_secrets: secrets });

  beforeEach(async () => {
    recorded.length = 0;
    schedule = [{ notify_attempts: 1, next_attempt_at: '2026-11-03T12:01:00.000Z', retries_exhausted: false }];
    mocks.alert.mockClear();
    site = await startFakeSite();
  });
  afterEach(async () => {
    await site.close();
  });

  it('records a failed notification at the options\' clock (M3-02: the database schedules the retry)', async () => {
    site.pages.set('/api/revalidate', { status: 500 });

    expect(await confirmSite(db, release, workerSite(), [], clock)).toBe('notify_failed');

    expect(recorded).toEqual([
      {
        p_release_id: 'rel',
        p_site_id: 's',
        p_notify_status: 'failed',
        p_live_status: null,
        p_error: { code: 'notify_failed', status: 500 },
        p_now: '2026-11-03T12:00:00.000Z',
      },
    ]);
  });

  it('a failed notification with a next attempt scheduled does not alert', async () => {
    site.pages.set('/api/revalidate', { status: 500 });
    expect(await confirmSite(db, release, workerSite(), [], clock)).toBe('notify_failed');
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it('alerts once that the retries are exhausted when the record says so (24 hours after the first failure)', async () => {
    site.pages.set('/api/revalidate', { status: 500 });
    schedule = [{ notify_attempts: 12, next_attempt_at: null, retries_exhausted: true }];

    expect(await confirmSite(db, release, workerSite(), [], clock)).toBe('notify_failed');

    expect(mocks.alert.mock.calls).toEqual([
      ['delivery.retries_exhausted', { tenantId: 't', releaseId: 'rel', number: 2, siteId: 's', attempts: 12, code: 'notify_failed', status: 500 }],
    ]);
  });

  it('a record that fails does not alert (the row is unchanged, so the sweep retries it)', async () => {
    site.pages.set('/api/revalidate', { status: 500 });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = { rpc: async () => ({ data: null, error: { code: '08006', message: 'connection failure' } }) } as unknown as SupabaseClient;

    expect(await confirmSite(failing, release, workerSite(), [], clock)).toBe('notify_failed');

    expect(mocks.alert).not.toHaveBeenCalled();
    vi.mocked(console.error).mockRestore();
  });

  it('records every status at the clock: an ok notification and its live status', async () => {
    site.pages.set('/api/revalidate', { status: 200 });
    expect(await confirmSite(db, release, workerSite(), [], clock)).toBe('ok');
    expect(recorded.map((r) => [r.p_notify_status, r.p_live_status, r.p_now])).toEqual([
      ['ok', null, '2026-11-03T12:00:00.000Z'],
      [null, 'ok', '2026-11-03T12:00:00.000Z'],
    ]);
  });

  it('clockOf: the options\' clock as an ISO timestamp, Date.now without one', () => {
    expect(clockOf(clock)).toBe('2026-11-03T12:00:00.000Z');
    const before = Date.now();
    const at = Date.parse(clockOf({}));
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
  });

  it('a site without a webhook secret is recorded as no_webhook_secret and is never called', async () => {
    expect(await confirmSite(db, release, workerSite(['']), [], {})).toBe('notify_failed');
    expect(recorded[0]).toMatchObject({ p_notify_status: 'failed', p_error: { code: 'no_webhook_secret', status: 0 } });
    expect(site.requests).toEqual([]);
  });

  it('stores at most 50 live-check failures in last_error, with the count of the rest', async () => {
    site.pages.set('/api/revalidate', { status: 200 });
    const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const targets: LiveTarget[] = Array.from({ length: 53 }, (_, i) => ({
      entryId: id(i),
      requestIds: [],
      failure: 'delivery_failed',
      checks: [],
      ownPath: '',
      contentHash: null,
      mediaUrls: [],
    }));

    expect(await confirmSite(db, release, workerSite(), targets, {})).toBe('not_confirmed');

    const last = recorded.at(-1)!;
    expect(last).toMatchObject({ p_notify_status: null, p_live_status: 'not_confirmed' });
    const error = last.p_error as { code: string; failures: unknown[]; more: number };
    expect(error.code).toBe('live_not_confirmed');
    expect(error.failures).toHaveLength(50);
    expect(error.more).toBe(3);
  });

  // Task 21 quality r1, Minor 6: the stored failures do not depend on the order targets settle in.
  it('stores the failures in entry order, so the same misses give the same last_error', async () => {
    site.pages.set('/api/revalidate', { status: 200 });
    const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const targets: LiveTarget[] = Array.from({ length: 53 }, (_, i) => ({
      entryId: id(52 - i),
      requestIds: [],
      failure: 'delivery_failed',
      checks: [],
      ownPath: '',
      contentHash: null,
      mediaUrls: [],
    }));

    await confirmSite(db, release, workerSite(), targets, {});

    const error = recorded.at(-1)!.p_error as { failures: Array<{ entryId: string }> };
    expect(error.failures.map((f) => f.entryId)).toEqual(Array.from({ length: 50 }, (_, i) => id(i)));
  });
});

// Task 21 quality r1, Minors 3 and 5: one confirmation path for the fast path and the sweep, and
// one site's error does not stop the others.
describe('confirmRelease', () => {
  let site: FakeSite;
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  let sites: unknown[];
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      if (fn === 'worker_sites') return { data: sites, error: null };
      // A failed notification of s2 exhausts its retries (M3-02); everything else is scheduled.
      if (fn === 'worker_record_delivery' && args.p_notify_status === 'failed') {
        const exhausted = args.p_site_id === 's2';
        return { data: [{ notify_attempts: exhausted ? 12 : 1, next_attempt_at: exhausted ? null : '2026-11-03T12:01:00Z', retries_exhausted: exhausted }], error: null };
      }
      return { data: null, error: null };
    },
  } as unknown as SupabaseClient;
  const release: DeliveredRelease = { tenantId: 't', tenantSlug: 'prufa', releaseId: 'rel', number: 2, bundle: bundle(2, []), previousBundle: null, requests: [] };
  const workerSite = (id: string, secrets: unknown = ['leyndo']) => ({ id, base_url: site.origin, revalidate_url: `${site.origin}/api/revalidate/${id}`, webhook_secrets: secrets });
  const recordedSites = () => calls.filter((c) => c.fn === 'worker_record_delivery').map((c) => c.args.p_site_id);

  beforeEach(async () => {
    calls.length = 0;
    mocks.alert.mockClear();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    site = await startFakeSite();
    for (const id of ['s1', 's2', 's3']) site.pages.set(`/api/revalidate/${id}`, { status: 200 });
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await site.close();
  });

  it('confirms every active site of the tenant', async () => {
    sites = [workerSite('s1'), workerSite('s2')];
    await confirmRelease(db, release, {});
    expect(calls[0]).toEqual({ fn: 'worker_sites', args: { p_tenant_id: 't' } });
    expect(new Set(recordedSites())).toEqual(new Set(['s1', 's2']));
  });

  it('a retry confirms only the sites it names; a site no longer active is skipped', async () => {
    sites = [workerSite('s1'), workerSite('s2')];
    site.pages.set('/api/revalidate/s2', { status: 500 });

    await confirmRelease(db, release, {}, new Set(['s2', 's3']));

    expect(site.requests.map((r) => r.path)).toEqual(['/api/revalidate/s2']);
    expect(recordedSites()).toEqual(['s2']);
    expect(mocks.alert).toHaveBeenCalledWith('delivery.retries_exhausted', expect.objectContaining({ siteId: 's2', attempts: 12 }));
  });

  it('one site’s error does not stop the others; the errors are thrown together after all settled', async () => {
    // A malformed row (no secret list) makes that site's confirmation throw.
    sites = [workerSite('s1', null), workerSite('s2'), workerSite('s3', null)];

    const error = await confirmRelease(db, release, {}).then(
      () => null,
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors).toHaveLength(2);
    expect(calls.filter((c) => c.fn === 'worker_record_delivery' && c.args.p_site_id === 's2').at(-1)?.args).toMatchObject({ p_live_status: 'ok' });
  });

  it('a tenant without a module is an error', async () => {
    sites = [];
    await expect(confirmRelease(db, { ...release, tenantSlug: 'onnur' }, {})).rejects.toThrow(/no module for tenant onnur/);
  });
});

// Decision 49.1: a fresh delivery waits until the pointer's public URL serves its release before
// any site is notified, within a bound; then the per-publish, per-resend and per-result log lines.
describe('confirmRelease: the public pointer', () => {
  let site: FakeSite;
  const events: string[] = [];
  const recorded: Array<Record<string, unknown>> = [];
  /** The worker_record_pointer_lag calls (M3-08), with how many notifications came before each. */
  const lags: Array<{ args: Record<string, unknown>; notifiedBefore: number }> = [];
  let lagError: { code: string; message: string } | null = null;
  let sites: unknown[];
  /** Called with each worker_record_delivery call, as it is made. */
  let onRecord: ((args: Record<string, unknown>) => void) | null = null;
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'worker_record_delivery') {
        recorded.push(args);
        onRecord?.(args);
      }
      if (fn === 'worker_record_pointer_lag') {
        lags.push({ args, notifiedBefore: events.filter((e) => e.startsWith('notify')).length });
        return lagError ? { data: null, error: lagError } : { data: true, error: null };
      }
      return { data: fn === 'worker_sites' ? sites : null, error: null };
    },
  } as unknown as SupabaseClient;
  const POINTER_URL = 'https://example.supabase.co/storage/v1/object/public/delivery/prufa/current.json';
  const published: DeliveredRelease = {
    tenantId: 't',
    tenantSlug: 'prufa',
    releaseId: 'rel',
    number: 2,
    bundle: bundle(2, [entry(E1, 'a', null)]),
    previousBundle: null,
    requests: [{ id: 'q1', entryId: E1, action: 'publish', wasDelivered: true }],
  };
  const workerSite = (id: string) => ({ id, base_url: site.origin, revalidate_url: `${site.origin}/api/revalidate/${id}`, webhook_secrets: ['leyndo'] });

  /** A fake clock (starting now) and a fake public fetch answering `releases` in order (the last repeats). */
  function pointerSeams(releases: number[]) {
    const c = { t: Date.now() };
    const urls: string[] = [];
    const fetch = (async (url: string) => {
      urls.push(String(url));
      const n = releases[Math.min(urls.length - 1, releases.length - 1)]!;
      events.push(`poll ${n}`);
      c.t += 20;
      return new Response(JSON.stringify({ format: 1, tenant: 'prufa', release: n, bundle: `releases/${n}.json`, generatedAt: 'x' }));
    }) as unknown as typeof globalThis.fetch;
    return { c, urls, seams: { fetch, now: () => c.t, sleep: async (ms: number) => void (c.t += ms) } };
  }

  let info: ReturnType<typeof vi.spyOn>;
  beforeEach(async () => {
    events.length = 0;
    recorded.length = 0;
    lags.length = 0;
    lagError = null;
    onRecord = null;
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    info = vi.spyOn(console, 'info').mockImplementation(() => {});
    site = await startFakeSite();
    site.handler = (req) => {
      if (req.method === 'POST') {
        events.push(`notify ${req.path}`);
        return { status: 200 };
      }
      return undefined;
    };
    for (const path of ['/n/a', '/n']) site.pages.set(path, { status: 200, html: entryMarker(E1, 'h-' + E1) });
    sites = [workerSite('s1')];
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    info.mockRestore();
    await site.close();
  });

  const infoLines = (label: string) => info.mock.calls.filter((c) => c[0] === `[cms-worker] ${label}`).map((c) => c[1] as Record<string, unknown>);

  it('polls the public pointer until it serves the release, and only then notifies', async () => {
    const p = pointerSeams([1, 1, 2]);
    const written = p.c.t;

    await confirmRelease(db, { ...published, pointerWrittenAt: written }, { pollMs: 20, timeoutMs: 1_000, pointer: p.seams });

    expect(p.urls).toEqual([POINTER_URL, POINTER_URL, POINTER_URL]);
    expect(events).toEqual(['poll 1', 'poll 1', 'poll 2', 'notify /api/revalidate/s1']);
    expect(recorded.at(-1)).toMatchObject({ p_site_id: 's1', p_live_status: 'ok' });
    expect(infoLines('pointer')).toEqual([{ tenant: 'prufa', release: 2, fresh: true, lagMs: 2_060, polls: 3 }]);
  });

  // M5-01 (finding 2): a run killed from here on leaves a row the sweep retries and alerts.
  describe('the withdrawal state, stored before the poll', () => {
    const withdrawing: DeliveredRelease = {
      ...published,
      bundle: bundle(2, []),
      previousBundle: bundle(1, [entry(E2, 'b', null)]),
      requests: [{ id: 'u2', entryId: E2, action: 'unpublish', wasDelivered: true }],
    };
    const state = {
      withdrawals: [{ entryId: E2, requestIds: ['u2'], checks: [{ path: '/n/b', expect: 'absent' }, { path: '/n', expect: 'absent' }], ownPath: '/n/b' }],
      withdrawals_others: false,
    };
    const clock = { pollMs: 20, timeoutMs: 1_000, now: () => Date.UTC(2026, 10, 5, 12, 0, 0) };

    it('is the first record of the run, one per site, before the first poll', async () => {
      sites = [workerSite('s1'), workerSite('s2')];
      site.pages.set('/n', { status: 200, html: html(releaseMeta(2), '<ul></ul>') });
      site.pages.set('/n/b', { status: 404 });
      const p = pointerSeams([2]);
      const pollsAtFirstRecord: number[] = [];
      const seen = {
        rpc: async (fn: string, args: Record<string, unknown>) => {
          if (fn === 'worker_record_delivery') pollsAtFirstRecord.push(p.urls.length);
          return (db as unknown as { rpc: typeof seen.rpc }).rpc(fn, args);
        },
      } as unknown as SupabaseClient;

      await confirmRelease(seen, { ...withdrawing, pointerWrittenAt: p.c.t }, { ...clock, pointer: p.seams });

      expect(pollsAtFirstRecord.slice(0, 2)).toEqual([0, 0]);
      expect(recorded.slice(0, 2)).toEqual(
        ['s1', 's2'].map((id) => ({ p_release_id: 'rel', p_site_id: id, p_notify_status: 'pending', p_live_status: null, p_error: state, p_now: '2026-11-05T12:00:00.000Z' })),
      );
    });

    it('is on the delivery when the run dies in the poll: nothing after it is recorded', async () => {
      const p = pointerSeams([1]);
      const killed = new Error('killed');
      await expect(confirmRelease(db, { ...withdrawing, pointerWrittenAt: p.c.t }, { ...clock, pointer: { ...p.seams, sleep: async () => Promise.reject(killed) } })).rejects.toBe(killed);
      expect(recorded.map((r) => [r.p_notify_status, r.p_live_status, r.p_error])).toEqual([['pending', null, state]]);
    });

    it('names what else the release has to confirm, so a withdrawal alone never settles it', async () => {
      const mixed: DeliveredRelease = { ...withdrawing, bundle: bundle(2, [entry(E1, 'a', null)]), requests: [...published.requests, ...withdrawing.requests] };
      const p = pointerSeams([2]);
      await confirmRelease(db, { ...mixed, pointerWrittenAt: p.c.t }, { ...clock, pointer: p.seams });
      expect(recorded[0]).toMatchObject({ p_notify_status: 'pending', p_error: { withdrawals_others: true } });
    });

    it('a retry stores it too (a delivery that has no row yet)', async () => {
      site.pages.set('/n', { status: 200, html: html(releaseMeta(2), '<ul></ul>') });
      site.pages.set('/n/b', { status: 404 });
      await confirmRelease(db, withdrawing, clock, new Set(['s1']));
      expect(recorded[0]).toMatchObject({ p_notify_status: 'pending', p_error: state });
    });

    it('a release that withdraws nothing records nothing before the notification', async () => {
      const p = pointerSeams([2]);
      await confirmRelease(db, { ...published, pointerWrittenAt: p.c.t }, { ...clock, pointer: p.seams });
      expect(recorded[0]).toMatchObject({ p_notify_status: 'ok' });
    });

    it('a withdrawal that cannot be checked is stored as such before the poll, and never recorded live', async () => {
      const unchecked: DeliveredRelease = { ...withdrawing, previousBundle: null };
      const entry = { entryId: E2, requestIds: ['u2'], checks: [], ownPath: null, unchecked: true };
      await confirmRelease(db, unchecked, clock, new Set(['s1']));
      expect(recorded.map((r) => r.p_notify_status)).toEqual(['pending', 'ok', null]);
      expect(recorded[0]).toMatchObject({ p_error: { withdrawals: [entry], withdrawals_others: true } });
      expect(recorded.at(-1)).toMatchObject({
        p_live_status: 'not_confirmed',
        p_error: { code: 'live_not_confirmed', failures: [{ entryId: E2, reason: 'withdrawal_unchecked' }], withdrawals: [entry], withdrawn: [], withdrawals_others: true },
      });
    });
  });

  it('polls once per release, not once per site', async () => {
    sites = [workerSite('s1'), workerSite('s2')];
    const p = pointerSeams([2]);
    await confirmRelease(db, { ...published, pointerWrittenAt: p.c.t }, { pollMs: 20, timeoutMs: 1_000, pointer: p.seams });
    expect(p.urls).toHaveLength(1);
    expect(events.filter((e) => e.startsWith('notify')).sort()).toEqual(['notify /api/revalidate/s1', 'notify /api/revalidate/s2']);
  });

  it('(c) never fresh within the bound: the site is still notified and the live check runs', async () => {
    const p = pointerSeams([1]);
    const written = p.c.t;

    await confirmRelease(db, { ...published, pointerWrittenAt: written }, { pollMs: 20, timeoutMs: 1_000, pointer: p.seams });

    expect(p.c.t).toBe(written + 120_000);
    expect(events.at(-1)).toBe('notify /api/revalidate/s1');
    expect(site.hits('/n/a')).toBeGreaterThan(0);
    expect(recorded.at(-1)).toMatchObject({ p_site_id: 's1', p_live_status: 'ok' });
    expect(infoLines('pointer')).toEqual([{ tenant: 'prufa', release: 2, fresh: false, lagMs: 120_000, polls: expect.any(Number) }]);
  });

  it('the bound is the run deadline less the live check and the margin when that is earlier', async () => {
    const p = pointerSeams([1]);
    const written = p.c.t;
    // 100 s left: 100 - 1 (this live check's timeout) - 10 = 89 s.
    await confirmRelease(db, { ...published, pointerWrittenAt: written }, { pollMs: 20, timeoutMs: 1_000, runDeadline: written + 100_000, pointer: p.seams });
    expect(p.c.t).toBe(written + 89_000);
    expect(events.at(-1)).toBe('notify /api/revalidate/s1');
  });

  it('a run deadline already too close: no poll, the site is notified at once', async () => {
    const p = pointerSeams([2]);
    const written = p.c.t;
    await confirmRelease(db, { ...published, pointerWrittenAt: written }, { pollMs: 20, timeoutMs: 1_000, runDeadline: written + 5_000, pointer: p.seams });
    expect(p.urls).toEqual([]);
    expect(events).toEqual(['notify /api/revalidate/s1']);
    expect(infoLines('pointer')).toEqual([{ tenant: 'prufa', release: 2, fresh: false, lagMs: 0, polls: 0 }]);
  });

  it('a retry (no pointerWrittenAt) does not poll', async () => {
    const p = pointerSeams([2]);
    await confirmRelease(db, published, { pollMs: 20, timeoutMs: 1_000, pointer: p.seams }, new Set(['s1']));
    expect(p.urls).toEqual([]);
    expect(events).toEqual(['notify /api/revalidate/s1']);
    expect(infoLines('pointer')).toEqual([]);
  });

  it('logs each resend and each live-check result per site, without URLs', async () => {
    // A page from the old pointer until the resend arrives.
    let resent = false;
    site.handler = (req) => {
      if (req.method === 'POST') {
        if (events.some((e) => e.startsWith('notify'))) resent = true;
        events.push(`notify ${req.path}`);
        return { status: 200 };
      }
      return req.path === '/n/a' && !resent ? { status: 200, html: entryMarker(E1, 'old') } : undefined;
    };
    sites = [workerSite('s1')];
    const p = pointerSeams([2]);
    // Written long enough ago that the resend is due at once (decision 48).
    const written = Date.now() - 40_000;
    p.c.t = written;

    await confirmRelease(db, { ...published, pointerWrittenAt: written }, { pollMs: 20, timeoutMs: 2_000, pointer: p.seams });

    expect(events.filter((e) => e.startsWith('notify'))).toHaveLength(2);
    const [resend] = infoLines('resend');
    expect(infoLines('resend')).toHaveLength(1);
    expect(resend).toMatchObject({ tenant: 'prufa', release: 2, siteId: 's1', ok: true });
    expect(resend!.msSincePointerWrite).toBeGreaterThanOrEqual(40_000);
    expect(infoLines('live check')).toEqual([{ tenant: 'prufa', release: 2, siteId: 's1', status: 'ok', failures: 0, notifyMs: expect.any(Number), checkMs: expect.any(Number), msSincePointerWrite: expect.any(Number) }]);
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/https?:|leyndo/);
  });

  it('logs a not confirmed result with its number of failures', async () => {
    site.pages.set('/n', { status: 500 });
    const p = pointerSeams([2]);
    await confirmRelease(db, { ...published, pointerWrittenAt: p.c.t }, { pollMs: 20, timeoutMs: 200, pointer: p.seams });
    expect(infoLines('live check')).toEqual([{ tenant: 'prufa', release: 2, siteId: 's1', status: 'not_confirmed', failures: 1, notifyMs: expect.any(Number), checkMs: expect.any(Number), msSincePointerWrite: expect.any(Number) }]);
  });

  // Phase 1b (docs-1.0:docs/plans/2026-12-03-publish-latency.md §4.5): the origin pointer first.
  describe('the origin pointer first (Phase 1b)', () => {
    const ORIGIN_URL = 'https://example.supabase.co/storage/v1/object/info/public/delivery/prufa/current.json';
    /** An origin seam whose row carries `metadata`, recording each read. */
    function originSeams(metadata: unknown) {
      const urls: string[] = [];
      const c = { t: Date.now() };
      const fetch = (async (url: string) => {
        urls.push(String(url));
        events.push('origin');
        c.t += 20;
        return new Response(JSON.stringify({ etag: '"x"', metadata }), { headers: { 'cf-cache-status': 'DYNAMIC' } });
      }) as unknown as typeof globalThis.fetch;
      return { urls, seams: { fetch, now: () => c.t, sleep: async (ms: number) => void (c.t += ms) } };
    }
    /** A CDN seam that serves release 1 until `open()`, then release 2: its poll waits on the gate. */
    function gatedCdn() {
      let isOpen = false;
      let release!: () => void;
      const opened = new Promise<void>((resolve) => (release = resolve));
      const c = { t: Date.now() };
      const fetch = (async () => {
        const n = isOpen ? 2 : 1;
        events.push(`poll ${n}`);
        c.t += 20;
        return new Response(JSON.stringify({ format: 1, tenant: 'prufa', release: n, bundle: `releases/${n}.json`, generatedAt: 'x' }));
      }) as unknown as typeof globalThis.fetch;
      const sleep = async (ms: number) => {
        c.t += ms;
        if (!isOpen) await opened;
      };
      const open = () => {
        isOpen = true;
        release();
      };
      return { c, open, seams: { fetch, now: () => c.t, sleep } };
    }
    const answer = (pointer: 'origin' | null, onNotify?: (n: number) => void) => {
      let n = 0;
      site.handler = (req) => {
        if (req.method !== 'POST') return undefined;
        events.push(`notify ${req.path}`);
        onNotify?.(++n);
        return { status: 200, html: JSON.stringify({ revalidated: true, ...(pointer ? { pointer } : {}) }) };
      };
    };
    const window = { pollMs: 20, timeoutMs: 1_000 };

    // Phase 5, P2: deliverTenant wires the build's onPointerWritten to the origin wait.
    describe('deliverTenant', () => {
      type Hook = (w: { tenantSlug: string; number: number; pointerWrittenAt: number }) => void;
      afterEach(() => {
        mocks.buildRelease = undefined;
      });
      /** A build that uploads the pointer (calling the hook), then `ends` decides how it finishes. */
      function fakeBuild(written: number, ends: () => Promise<void>, status: 'delivered' | 'failed') {
        mocks.buildRelease = async (_tenantId, options) => {
          events.push('pointer written');
          (options.onPointerWritten as Hook)({ tenantSlug: 'prufa', number: 2, pointerWrittenAt: written });
          await ends();
          events.push(`build ${status}`);
          return status === 'delivered'
            ? { status, releaseId: 'rel', number: 2, omitted: [], bundle: published.bundle, previousBundle: null, requests: published.requests, pointerWrittenAt: written, pointerMetadata: true }
            : { status, releaseId: 'rel', number: 2, omitted: [] };
        };
      }

      it('starts the origin read when the pointer is written, before the build returns, and notifies only after it returns', async () => {
        answer('origin');
        const cdn = gatedCdn();
        const o = originSeams({ format: 1, tenant: 'prufa', release: 2 });
        // The rest of the build (read-back, finish) takes a while after the upload.
        fakeBuild(cdn.c.t, () => new Promise((r) => setTimeout(r, 40)), 'delivered');
        await deliverTenant('t', { db, ...window, pointer: cdn.seams, origin: o.seams });
        expect(events.slice(0, 3)).toEqual(['pointer written', 'origin', 'build delivered']);
        expect(events.filter((e) => e === 'origin')).toHaveLength(1);
        expect(events.at(-1)).toBe('notify /api/revalidate/s1');
        expect(recorded.at(-1)).toMatchObject({ p_site_id: 's1', p_live_status: 'ok' });
      });

      it('a build that fails after the pointer upload notifies nothing, and its origin read has ended when it returns', async () => {
        answer('origin');
        const cdn = gatedCdn();
        let originEnded = false;
        const o = originSeams({ format: 1, tenant: 'prufa', release: 2 });
        const fetch = o.seams.fetch;
        o.seams.fetch = (async (...args: Parameters<typeof fetch>) => {
          await new Promise((r) => setTimeout(r, 30));
          const response = await fetch(...args);
          originEnded = true;
          return response;
        }) as typeof fetch;
        fakeBuild(cdn.c.t, async () => {}, 'failed');
        const result = await deliverTenant('t', { db, ...window, pointer: cdn.seams, origin: o.seams });
        expect(result).toMatchObject({ status: 'failed' });
        expect(originEnded).toBe(true);
        expect(events.some((e) => e.startsWith('notify'))).toBe(false);
        expect(recorded).toEqual([]);
      });

      it('a delivered release with no active site still ends its origin read before returning', async () => {
        sites = [];
        const cdn = gatedCdn();
        let originEnded = false;
        const o = originSeams({ format: 1, tenant: 'prufa', release: 2 });
        const fetch = o.seams.fetch;
        o.seams.fetch = (async (...args: Parameters<typeof fetch>) => {
          await new Promise((r) => setTimeout(r, 30));
          const response = await fetch(...args);
          originEnded = true;
          return response;
        }) as typeof fetch;
        fakeBuild(cdn.c.t, async () => {}, 'delivered');
        await deliverTenant('t', { db, ...window, pointer: cdn.seams, origin: o.seams });
        expect(originEnded).toBe(true);
      });
    });

    // Phase 5, P2: the build started the origin wait at the pointer upload; confirmRelease uses it.
    it('uses an origin wait the build already started, and reads the origin route no second time', async () => {
      answer('origin');
      const cdn = gatedCdn();
      const o = originSeams({ format: 1, tenant: 'prufa', release: 2 });
      let resolveWait!: (r: { fresh: boolean; lagMs: number; polls: number; cache: string | null; metadataRelease: number | null }) => void;
      const originWait = new Promise<{ fresh: boolean; lagMs: number; polls: number; cache: string | null; metadataRelease: number | null }>((r) => (resolveWait = r));
      const done = confirmRelease(db, { ...published, pointerWrittenAt: cdn.c.t, pointerMetadata: true, originWait }, { ...window, pointer: cdn.seams, origin: o.seams });
      // Nothing is notified while the started wait is still running.
      await new Promise((r) => setTimeout(r, 30));
      expect(events).toEqual([]);
      resolveWait({ fresh: true, lagMs: 300, polls: 1, cache: 'DYNAMIC', metadataRelease: 2 });
      await done;
      expect(o.urls).toEqual([]);
      expect(events).toEqual(['notify /api/revalidate/s1']);
      expect(recorded.at(-1)).toMatchObject({ p_site_id: 's1', p_live_status: 'ok' });
      expect(lags).toEqual([]);
    });

    it('a started origin wait that found the release not fresh sends every site through the CDN wait, as before', async () => {
      answer('origin');
      const cdn = gatedCdn();
      setTimeout(cdn.open, 30);
      const o = originSeams({ format: 1, tenant: 'prufa', release: 2 });
      const originWait = Promise.resolve({ fresh: false, lagMs: 10_000, polls: 40, cache: 'DYNAMIC', metadataRelease: 1 });
      await confirmRelease(db, { ...published, pointerWrittenAt: cdn.c.t, pointerMetadata: true, originWait }, { ...window, pointer: cdn.seams, origin: o.seams });
      expect(o.urls).toEqual([]);
      expect(events.indexOf('notify /api/revalidate/s1')).toBeGreaterThan(events.indexOf('poll 2'));
      expect(lags).toHaveLength(1);
    });

    // Phase 4: no site reads the CDN pointer, so the public pointer poll never starts and the release
    // keeps no pointer lag (null: not measured); the confirmation is unchanged.
    it('a site answering pointer "origin" is notified and confirmed with no CDN poll at all, and no pointer lag recorded', async () => {
      answer('origin');
      const cdn = gatedCdn();
      const o = originSeams({ format: 1, tenant: 'prufa', release: 2 });
      await confirmRelease(db, { ...published, pointerWrittenAt: cdn.c.t, pointerMetadata: true }, { ...window, pointer: cdn.seams, origin: o.seams });

      expect(events).toEqual(['origin', 'notify /api/revalidate/s1']);
      expect(recorded.at(-1)).toMatchObject({ p_site_id: 's1', p_live_status: 'ok' });
      expect(o.urls).toEqual([ORIGIN_URL]);
      expect(lags).toEqual([]);
      expect(infoLines('pointer')).toEqual([]);
      expect(infoLines('origin pointer')).toEqual([{ tenant: 'prufa', release: 2, fresh: true, lagMs: expect.any(Number), polls: 1, cache: 'DYNAMIC', metadataRelease: 2 }]);
      expect(infoLines('live check')).toEqual([expect.objectContaining({ status: 'ok', pointer: 'origin' })]);
      expect(infoLines('renotify')).toEqual([]);
    });

    it('one site of each kind: the CDN poll starts once, for the site that reads it, and its lag is recorded once', async () => {
      const cdn = gatedCdn();
      const legacy = await startFakeSite();
      // The CDN serves the release only once the origin site is confirmed: an origin site that waited
      // for the CDN would wait for the fallback, and be confirmed after the poll saw the release.
      onRecord = (args) => {
        if (args.p_site_id === 's1' && args.p_live_status === 'ok') {
          events.push('live s1');
          cdn.open();
        }
      };
      const fallback = setTimeout(cdn.open, 2_000);
      try {
        site.handler = (req) => {
          if (req.method !== 'POST') return undefined;
          events.push('notify origin-site');
          return { status: 200, html: JSON.stringify({ revalidated: true, pointer: 'origin' }) };
        };
        legacy.handler = (req) => {
          if (req.method !== 'POST') return undefined;
          events.push('notify cdn-site');
          return { status: 200, html: JSON.stringify({ revalidated: true }) };
        };
        for (const path of ['/n/a', '/n']) legacy.pages.set(path, { status: 200, html: entryMarker(E1, 'h-' + E1) });
        sites = [workerSite('s1'), { id: 's2', base_url: legacy.origin, revalidate_url: `${legacy.origin}/api/revalidate/s2`, webhook_secrets: ['leyndo'] }];
        const o = originSeams({ format: 1, tenant: 'prufa', release: 2 });
        await confirmRelease(db, { ...published, pointerWrittenAt: cdn.c.t, pointerMetadata: true }, { ...window, pointer: cdn.seams, origin: o.seams });

        expect(events.filter((e) => e === 'poll 1')).toHaveLength(1);
        expect(events.filter((e) => e === 'notify cdn-site')).toHaveLength(2); // notified, then again after the CDN
        expect(events.filter((e) => e === 'notify origin-site')).toHaveLength(1);
        expect(lags).toHaveLength(1);
        expect(infoLines('pointer')).toHaveLength(1);
        expect(recorded.filter((r) => r.p_live_status === 'ok').map((r) => r.p_site_id)).toEqual(['s1', 's2']);
        // The origin site was confirmed while the CDN still served the old pointer, and the CDN site was
        // notified again only after the poll saw the release.
        expect(events.indexOf('live s1')).toBeLessThan(events.indexOf('poll 2'));
        expect(events.lastIndexOf('notify cdn-site')).toBeGreaterThan(events.indexOf('poll 2'));
      } finally {
        clearTimeout(fallback);
        await legacy.close();
      }
    });

    it('a site that does not answer "origin" is notified at once, waits for the CDN, is notified again, then confirmed', async () => {
      const cdn = gatedCdn();
      answer(null, (n) => {
        if (n === 1) setTimeout(cdn.open, 30);
      });
      const o = originSeams({ format: 1, tenant: 'prufa', release: 2 });
      await confirmRelease(db, { ...published, pointerWrittenAt: cdn.c.t, pointerMetadata: true }, { ...window, pointer: cdn.seams, origin: o.seams });

      // Phase 4: the CDN poll starts only once a site answers without "origin".
      expect(events).toEqual(['origin', 'notify /api/revalidate/s1', 'poll 1', 'poll 2', 'notify /api/revalidate/s1']);
      expect(lags).toHaveLength(1);
      expect(infoLines('renotify')).toEqual([{ tenant: 'prufa', release: 2, siteId: 's1', msSincePointerWrite: expect.any(Number), ok: true }]);
      expect(infoLines('live check')).toEqual([expect.objectContaining({ status: 'ok', pointer: 'legacy' })]);
      expect(recorded.at(-1)).toMatchObject({ p_site_id: 's1', p_live_status: 'ok' });
    });

    it.each([
      ['names no release ({}: a worker without Phase 1a)', {}],
      ['names an older release', { release: 1 }],
    ])('when the origin %s within the bound, every site waits for the CDN first, as before', async (_name, metadata) => {
      answer('origin');
      const cdn = gatedCdn();
      setTimeout(cdn.open, 30);
      const o = originSeams(metadata);
      await confirmRelease(db, { ...published, pointerWrittenAt: cdn.c.t, pointerMetadata: true }, { ...window, pointer: cdn.seams, origin: o.seams });

      const notifyAt = events.indexOf('notify /api/revalidate/s1');
      expect(notifyAt).toBeGreaterThan(events.indexOf('poll 2'));
      expect(events.filter((e) => e.startsWith('notify'))).toHaveLength(1);
      expect(infoLines('origin pointer')).toEqual([expect.objectContaining({ fresh: false })]);
      expect(infoLines('live check')).toEqual([expect.not.objectContaining({ pointer: expect.anything() })]);
    });

    // §4.6: two overlapping deliveries to one site each keep their own bound (at most 1 + FRESH_MAX_RESENDS
    // webhooks), and neither blocks the other's. With a 1 s window and RESEND_INTERVAL_MS of 10 s,
    // each makes its notification and one resend.
    it('two concurrent deliveries to one site: each bounded on its own, the site always stale', async () => {
      const posts: number[] = [];
      site.handler = (req) => {
        if (req.method === 'POST') {
          posts.push((JSON.parse(req.body.toString('utf8')) as { release: number }).release);
          return { status: 200, html: '{"revalidated":true,"pointer":"origin"}' };
        }
        return req.path === '/n/a' ? { status: 200, html: entryMarker(E1, 'old') } : undefined;
      };
      const second: DeliveredRelease = { ...published, releaseId: 'rel3', number: 3, bundle: bundle(3, [entry(E1, 'a', null)]) };
      const p = pointerSeams([3]);
      const o = originSeams({ release: 3 });
      await Promise.all([
        confirmRelease(db, { ...published, pointerWrittenAt: p.c.t, pointerMetadata: true }, { ...window, pointer: p.seams, origin: o.seams }),
        confirmRelease(db, { ...second, pointerWrittenAt: p.c.t, pointerMetadata: true }, { ...window, pointer: p.seams, origin: o.seams }),
      ]);
      expect(posts.filter((n) => n === 2)).toHaveLength(2);
      expect(posts.filter((n) => n === 3)).toHaveLength(2);
      expect(posts.length).toBeLessThanOrEqual(2 * (1 + FRESH_MAX_RESENDS));
      expect(recorded.filter((r) => r.p_live_status === 'not_confirmed').map((r) => r.p_release_id).sort()).toEqual(['rel', 'rel3']);
    });

    // §4.6 (security review r1): the renotify of a CDN-reading site is the first of its FRESH_MAX_RESENDS
    // sends, and the next waits RESEND_INTERVAL_MS after it. With a 1 s window the site always stale:
    // notify and renotify only, per delivery, and two overlapping deliveries stay inside 2 × (1 + 3).
    it('a CDN-reading site, always stale: notify and renotify, no resend within the interval; two deliveries stay bounded', async () => {
      const posts: number[] = [];
      site.handler = (req) => {
        if (req.method === 'POST') {
          posts.push((JSON.parse(req.body.toString('utf8')) as { release: number }).release);
          return { status: 200, html: '{"revalidated":true}' };
        }
        return req.path === '/n/a' ? { status: 200, html: entryMarker(E1, 'old') } : undefined;
      };
      const second: DeliveredRelease = { ...published, releaseId: 'rel3', number: 3, bundle: bundle(3, [entry(E1, 'a', null)]) };
      const p = pointerSeams([3]);
      const o = originSeams({ release: 3 });
      // Written a minute ago, so decision 48's moment has passed and only the bound holds a resend back.
      const written = Date.now() - 60_000;
      await Promise.all([
        confirmRelease(db, { ...published, pointerWrittenAt: written, pointerMetadata: true }, { ...window, pointer: p.seams, origin: o.seams }),
        confirmRelease(db, { ...second, pointerWrittenAt: written, pointerMetadata: true }, { ...window, pointer: p.seams, origin: o.seams }),
      ]);
      expect(posts.filter((n) => n === 2)).toHaveLength(2);
      expect(posts.filter((n) => n === 3)).toHaveLength(2);
      expect(posts.length).toBeLessThanOrEqual(2 * (1 + FRESH_MAX_RESENDS));
      expect(infoLines('renotify')).toHaveLength(2);
      expect(infoLines('resend')).toEqual([]);
      expect(recorded.filter((r) => r.p_live_status === 'not_confirmed').map((r) => r.p_release_id).sort()).toEqual(['rel', 'rel3']);
    });

    // §4.6 over a window long enough for every resend (the interval scaled down through the test seam):
    // at most 1 + FRESH_MAX_RESENDS webhooks per delivery, each send after the first at least one
    // interval after the previous, for a site reading the origin and one reading the CDN.
    it.each([
      ['a site answering "origin"', '{"revalidated":true,"pointer":"origin"}', 'notify,resend,resend,resend'],
      ['a CDN-reading site', '{"revalidated":true}', 'notify,renotify,resend,resend'],
    ])('the bound over a long window: %s, always stale', async (_name, reply, kinds) => {
      const INTERVAL = 150;
      site.handler = (req) => {
        if (req.method === 'POST') return { status: 200, html: reply };
        return req.path === '/n/a' ? { status: 200, html: entryMarker(E1, 'old') } : undefined;
      };
      // When the worker sends each webhook, not when it reaches the site: the bound is on the sending, and
      // a busy machine can deliver one late and the next on time.
      const at: number[] = [];
      const realFetch = globalThis.fetch;
      const sending = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        if (init?.method === 'POST') at.push(Date.now());
        return realFetch(input, init);
      });
      const p = pointerSeams([2]);
      const o = originSeams({ release: 2 });
      await confirmRelease(
        db,
        { ...published, pointerWrittenAt: Date.now() - 60_000, pointerMetadata: true },
        { pollMs: 20, timeoutMs: 1_500, resendIntervalMs: INTERVAL, pointer: p.seams, origin: o.seams },
      ).finally(() => sending.mockRestore());
      expect(at).toHaveLength(1 + FRESH_MAX_RESENDS);
      for (let i = 2; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(INTERVAL - 5);
      const sent = ['notify', ...infoLines('renotify').map(() => 'renotify'), ...infoLines('resend').map(() => 'resend')];
      expect(sent.join(',')).toBe(kinds);
      expect(recorded.at(-1)).toMatchObject({ p_live_status: 'not_confirmed' });
    });

    it('the origin wait ends where the live check and the finish margin must still fit before the run deadline', async () => {
      answer('origin');
      const p = pointerSeams([2]);
      const o = originSeams({});
      const written = p.c.t;
      // runDeadline - timeout (1 s) - FINISH_MARGIN_MS (10 s) = written + 500 ms: no time for 10 s of polling.
      await confirmRelease(db, { ...published, pointerWrittenAt: written, pointerMetadata: true }, { ...window, runDeadline: Date.now() + 11_500, pointer: p.seams, origin: o.seams });
      const [line] = infoLines('origin pointer');
      expect(line).toMatchObject({ fresh: false });
      expect(line!.polls as number).toBeLessThanOrEqual(3);
    });

    it('does not read the origin without the build’s pointer metadata (a build from before Phase 1a, or a retry)', async () => {
      const p = pointerSeams([2]);
      const o = originSeams({ release: 2 });
      await confirmRelease(db, { ...published, pointerWrittenAt: p.c.t }, { ...window, pointer: p.seams, origin: o.seams });
      await confirmRelease(db, { ...published, pointerMetadata: true }, { ...window, pointer: p.seams, origin: o.seams });
      expect(o.urls).toEqual([]);
      expect(infoLines('origin pointer')).toEqual([]);
    });
  });

  describe('bounded (Phase 1b resends)', () => {
    afterEach(() => {
      vi.useRealTimers();
    });
    it('runs at most `max` times, a call within `intervalMs` of the last doing nothing', async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      const fn = vi.fn(async () => {});
      const limited = bounded(fn, 3, 10_000);
      await limited();
      await limited();
      expect(fn).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(9_999);
      await limited();
      expect(fn).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      await limited();
      vi.advanceTimersByTime(10_000);
      await limited();
      vi.advanceTimersByTime(60_000);
      await limited();
      expect(fn).toHaveBeenCalledTimes(3);
    });
    it('once is bounded at one call', async () => {
      const fn = vi.fn(async () => {});
      const one = once(fn);
      await one();
      await one();
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });

  // M3-08: the lag is stored on the release, before any site is notified.
  describe('the pointer lag is stored per release (M3-08)', () => {
    it('at 0 s: the public pointer served the release on the first read', async () => {
      const p = pointerSeams([2]);
      const written = p.c.t;
      // This fetch takes no time on the fake clock.
      const fetch = (async () => new Response(JSON.stringify({ format: 1, tenant: 'prufa', release: 2, bundle: 'releases/2.json', generatedAt: 'x' }))) as unknown as typeof globalThis.fetch;

      await confirmRelease(db, { ...published, pointerWrittenAt: written }, { pollMs: 20, timeoutMs: 1_000, pointer: { ...p.seams, fetch } });

      expect(lags).toEqual([{ args: { p_release_id: 'rel', p_lag_ms: 0, p_fresh: true }, notifiedBefore: 0 }]);
      expect(events).toEqual(['notify /api/revalidate/s1']);
    });

    it('after a delay: the write to the first fresh public read', async () => {
      const p = pointerSeams([1, 1, 1, 2]);
      await confirmRelease(db, { ...published, pointerWrittenAt: p.c.t }, { pollMs: 1_000, timeoutMs: 1_000, pointer: p.seams });
      // Three stale reads and pauses of 1 s (20 ms per fetch on the fake clock), then the fresh read.
      expect(lags).toEqual([{ args: { p_release_id: 'rel', p_lag_ms: 3_080, p_fresh: true }, notifiedBefore: 0 }]);
    });

    it('as bound reached: never fresh within the bound', async () => {
      const p = pointerSeams([1]);
      await confirmRelease(db, { ...published, pointerWrittenAt: p.c.t }, { pollMs: 20, timeoutMs: 1_000, pointer: p.seams });
      expect(lags).toEqual([{ args: { p_release_id: 'rel', p_lag_ms: 120_000, p_fresh: false }, notifiedBefore: 0 }]);
      expect(events.at(-1)).toBe('notify /api/revalidate/s1');
    });

    it('as bound reached at 0 s when the run deadline left no time to poll', async () => {
      const p = pointerSeams([2]);
      const written = p.c.t;
      await confirmRelease(db, { ...published, pointerWrittenAt: written }, { pollMs: 20, timeoutMs: 1_000, runDeadline: written + 5_000, pointer: p.seams });
      expect(lags.map((l) => l.args)).toEqual([{ p_release_id: 'rel', p_lag_ms: 0, p_fresh: false }]);
    });

    it('a fractional clock is stored in whole milliseconds', async () => {
      const p = pointerSeams([1, 2]);
      const written = p.c.t;
      p.c.t += 0.4;
      await confirmRelease(db, { ...published, pointerWrittenAt: written }, { pollMs: 1_000, timeoutMs: 1_000, pointer: p.seams });
      expect(lags.map((l) => l.args.p_lag_ms)).toEqual([1_040]);
    });

    it('nothing is stored on a retry (no poll) or for a tenant without an active site', async () => {
      const p = pointerSeams([2]);
      await confirmRelease(db, published, { pollMs: 20, timeoutMs: 1_000, pointer: p.seams }, new Set(['s1']));
      sites = [];
      await confirmRelease(db, { ...published, pointerWrittenAt: p.c.t }, { pollMs: 20, timeoutMs: 1_000, pointer: p.seams });
      expect(lags).toEqual([]);
    });

    it('a failure to store the lag is logged, and the sites are still notified and checked', async () => {
      lagError = { code: 'P0001', message: 'forbidden' };
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const p = pointerSeams([2]);
        await confirmRelease(db, { ...published, pointerWrittenAt: p.c.t }, { pollMs: 20, timeoutMs: 1_000, pointer: p.seams });
        expect(lags).toHaveLength(1);
        expect(events.at(-1)).toBe('notify /api/revalidate/s1');
        expect(recorded.at(-1)).toMatchObject({ p_site_id: 's1', p_live_status: 'ok' });
        expect(error).toHaveBeenCalledWith('[cms-worker] release 2: the pointer lag was not recorded', expect.anything());
      } finally {
        error.mockRestore();
      }
    });
  });
});

// M3-09: §7.4's re-send, per site and delivery (decisions 48.1 and 49).
describe('confirmSite: §7.4 re-send on a stale hash (M3-09)', () => {
  let site: FakeSite;
  const recorded: Array<Record<string, unknown>> = [];
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'worker_record_delivery') recorded.push(args);
      return { data: null, error: null };
    },
  } as unknown as SupabaseClient;
  const release: DeliveredRelease = { tenantId: 't', tenantSlug: 'prufa', releaseId: 'rel', number: 2, bundle: bundle(2, []), previousBundle: null, requests: [] };
  const target = (id: string, path: string): LiveTarget => ({ entryId: id, requestIds: ['r-' + id], failure: null, checks: [{ path, expect: 'present' }], ownPath: path, contentHash: 'new-' + id, mediaUrls: [] });
  const webhooks = () => site.requests.filter((r) => r.method === 'POST').length;
  let info: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    recorded.length = 0;
    info = vi.spyOn(console, 'info').mockImplementation(() => {});
    site = await startFakeSite();
    site.pages.set('/api/revalidate', { status: 200 });
  });
  afterEach(async () => {
    info.mockRestore();
    await site.close();
  });
  const confirm = (targets: LiveTarget[]) =>
    confirmSite(db, release, { id: 's', base_url: site.origin, revalidate_url: `${site.origin}/api/revalidate`, webhook_secrets: ['leyndo'] }, targets, { pollMs: 20, timeoutMs: 400 });

  it('sends the webhook again once per site, however many entries’ pages still show the old hash, then records live not confirmed', async () => {
    // A newer release marker in the layout changes nothing (§7.4).
    site.pages.set('/a', { status: 200, html: html(releaseMeta(99), entryMarker(E1, 'old')) });
    site.pages.set('/b', { status: 200, html: html(releaseMeta(99), entryMarker(E2, 'old')) });
    expect(await confirm([target(E1, '/a'), target(E2, '/b')])).toBe('not_confirmed');
    expect(webhooks()).toBe(2); // the notification and one resend
    // A timer can fire just before its time, and a poll that then begins as the window closes ends as
    // `timeout`. That an old hash gives `stale_hash` is live-check.test.ts's, on a fake clock.
    const reason = expect.stringMatching(/^(stale_hash|timeout)$/);
    expect(recorded.at(-1)).toMatchObject({
      p_live_status: 'not_confirmed',
      p_error: { code: 'live_not_confirmed', failures: expect.arrayContaining([{ entryId: E1, path: '/a', reason }, { entryId: E2, path: '/b', reason }]) },
    });
  });
  it('records live once the pages show the new hash after the resend', async () => {
    const after = (id: string) => () => ({ status: 200, html: entryMarker(id, webhooks() > 1 ? 'new-' + id : 'old') });
    site.pages.set('/a', after(E1));
    site.pages.set('/b', after(E2));
    expect(await confirm([target(E1, '/a'), target(E2, '/b')])).toBe('ok');
    expect(webhooks()).toBe(2);
    expect(recorded.at(-1)).toMatchObject({ p_live_status: 'ok' });
  });
  it('does not send the webhook again when every page shows the new hash', async () => {
    site.pages.set('/a', { status: 200, html: entryMarker(E1, 'new-' + E1) });
    expect(await confirm([target(E1, '/a')])).toBe('ok');
    expect(webhooks()).toBe(1);
  });
});

// M3-03: a not_confirmed delivery is retried on M3-02's schedule (the database keeps it; the
// selection and supersession are in 105_not_confirmed_retry and pipeline.integration.test.ts).
describe('confirmSite: retries after not_confirmed (M3-03)', () => {
  let site: FakeSite;
  const recorded: Array<Record<string, unknown>> = [];
  /** What api.worker_record_delivery answers for the live status: the delivery's schedule after the call. */
  let schedule: unknown;
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'worker_record_delivery') recorded.push(args);
      if (fn === 'worker_sites') return { data: [workerSite()], error: null };
      return { data: fn === 'worker_record_delivery' ? schedule : null, error: null };
    },
  } as unknown as SupabaseClient;
  const clock = { now: () => Date.UTC(2026, 10, 3, 12, 0, 0) };
  const E = E1;
  const published: DeliveredRelease = {
    tenantId: 't',
    tenantSlug: 'prufa',
    releaseId: 'rel',
    number: 2,
    bundle: bundle(2, [entry(E, 'a', '2026-01-01T00:00:00.000Z')]),
    previousBundle: null,
    requests: [{ id: 'q1', entryId: E, action: 'publish', wasDelivered: true }],
  };
  const workerSite = (): WorkerSite => ({ id: 's', base_url: site.origin, revalidate_url: `${site.origin}/api/revalidate`, webhook_secrets: ['leyndo'] });
  const webhooks = () => site.requests.filter((r) => r.method === 'POST').length;
  /** The entry's own page and the listing, at the hash the fake site currently renders. */
  const serve = (hash: string) => {
    site.pages.set('/n/a', { status: 200, html: entryMarker(E, hash) });
    site.pages.set('/n', { status: 200, html: entryMarker(E, hash) });
  };
  const fast = { ...clock, pollMs: 20, timeoutMs: 300 };

  beforeEach(async () => {
    recorded.length = 0;
    schedule = [{ notify_attempts: 1, next_attempt_at: '2026-11-03T12:01:00.000Z', retries_exhausted: false }];
    mocks.alert.mockClear();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.spyOn(console, 'info').mockImplementation(() => {});
    site = await startFakeSite();
    site.pages.set('/api/revalidate', { status: 200 });
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.mocked(console.info).mockRestore();
    await site.close();
  });

  it('a stale page that becomes fresh on the second attempt ends ok: re-notified, then live-checked in full', async () => {
    serve('old');
    await confirmRelease(db, published, fast);
    expect(recorded.map((r) => [r.p_notify_status, r.p_live_status])).toEqual([
      ['ok', null],
      [null, 'not_confirmed'],
    ]);
    expect(mocks.alert).not.toHaveBeenCalled(); // a next attempt is scheduled
    const before = webhooks();

    // The site has caught up by the sweep's retry (no pointer wait on a retry).
    serve('h-' + E);
    recorded.length = 0;
    schedule = [{ notify_attempts: 2, next_attempt_at: null, retries_exhausted: false }];
    await confirmRelease(db, published, { ...fast, now: () => clock.now() + 60_000 }, new Set(['s']));

    expect(webhooks() - before).toBe(1); // notified again
    expect(recorded.map((r) => [r.p_notify_status, r.p_live_status, r.p_now])).toEqual([
      ['ok', null, '2026-11-03T12:01:00.000Z'],
      [null, 'ok', '2026-11-03T12:01:00.000Z'],
    ]);
    expect(recorded.at(-1)?.p_error).toBeNull();
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it('a page still stale on a retry is recorded not_confirmed again, without an alert while a next attempt is due', async () => {
    serve('old');
    schedule = [{ notify_attempts: 3, next_attempt_at: '2026-11-03T12:05:00.000Z', retries_exhausted: false }];
    await confirmRelease(db, published, fast, new Set(['s']));
    expect(recorded.at(-1)).toMatchObject({ p_notify_status: null, p_live_status: 'not_confirmed', p_error: { code: 'live_not_confirmed' } });
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it('alerts once that the retries are exhausted when the not_confirmed record says so (24 hours after the first failure)', async () => {
    serve('old');
    schedule = [{ notify_attempts: 12, next_attempt_at: null, retries_exhausted: true }];
    expect(await confirmSite(db, published, workerSite(), [{ entryId: E, requestIds: ['q1'], failure: null, checks: [{ path: '/n', expect: 'present' }], ownPath: '/n/a', contentHash: 'h-' + E, mediaUrls: [] }], fast)).toBe(
      'not_confirmed',
    );
    expect(mocks.alert.mock.calls).toEqual([
      ['delivery.retries_exhausted', { tenantId: 't', releaseId: 'rel', number: 2, siteId: 's', attempts: 12, code: 'live_not_confirmed', failures: 1 }],
    ]);
  });
});

// W1 (spec §5.6, §7.2, §7.4): an unconfirmed withdrawal is checked again after its release is
// superseded. The delivery stores the withdrawal checks it could not confirm, computed while the
// bundles exist; the retry runs only those, against the stored paths.
describe('withdrawal state (W1)', () => {
  let site: FakeSite;
  const recorded: Array<Record<string, unknown>> = [];
  let schedule: unknown = [{ notify_attempts: 2, next_attempt_at: '2026-11-03T12:02:00.000Z', retries_exhausted: false }];
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'worker_record_delivery') recorded.push(args);
      return { data: fn === 'worker_record_delivery' ? schedule : null, error: null };
    },
  } as unknown as SupabaseClient;
  const clock = { now: () => Date.UTC(2026, 10, 3, 12, 0, 0), pollMs: 20, timeoutMs: 300 };
  const workerSite = (): WorkerSite => ({ id: 's', base_url: site.origin, revalidate_url: `${site.origin}/api/revalidate`, webhook_secrets: ['leyndo'] });
  const gone = (id: string): StoredWithdrawal => ({ entryId: id, requestIds: ['u-' + id], checks: [{ path: `/n/${id}`, expect: 'absent' }, { path: '/n', expect: 'absent' }], ownPath: `/n/${id}` });
  const release = { tenantId: 't', tenantSlug: 'prufa', releaseId: 'rel-17', number: 17, notifyRelease: 18 };
  const state = (over: Partial<WithdrawalState> = {}): WithdrawalState => ({ pending: [gone(E1)], withdrawn: [], others: false, alerted: false, hourOver: false, expired: false, ...over });
  const errors = () => recorded.map((r) => r.p_error as Record<string, unknown> | null);

  beforeEach(async () => {
    recorded.length = 0;
    schedule = [{ notify_attempts: 2, next_attempt_at: '2026-11-03T12:02:00.000Z', retries_exhausted: false }];
    mocks.alert.mockClear();
    site = await startFakeSite();
    site.pages.set('/api/revalidate', { status: 200 });
    site.pages.set('/n', { status: 200, html: html(releaseMeta(18), '<ul></ul>') });
  });
  afterEach(async () => {
    await site.close();
  });

  const current = bundle(3, [entry(E1, 'a', '2026-03-01T00:00:00.000Z')]);
  const previous = bundle(2, [entry(E1, 'a', '2026-03-01T00:00:00.000Z'), entry(E2, 'b', '2026-02-01T00:00:00.000Z')]);

  // Decision 107: retention by expiry deletes the release before the latest while a retry may still ask.
  describe('the release before is deleted', () => {
    const requests = [
      { id: 'q1', entryId: E1, action: 'publish' as const, wasDelivered: true },
      { id: 'q2', entryId: E2, action: 'unpublish' as const, wasDelivered: true },
    ];
    const retry = (previousBundle: DeliveredRelease['previousBundle'], over: Partial<DeliveredRelease> = {}): DeliveredRelease => ({
      tenantId: 't', tenantSlug: 'prufa', releaseId: 'rel-3', number: 3, bundle: current, previousBundle, requests, ...over,
    });
    const withSites = { rpc: async (fn: string, args: Record<string, unknown>) => (fn === 'worker_sites' ? { data: [workerSite()], error: null } : db.rpc(fn, args)) } as unknown as SupabaseClient;
    const last = () => recorded.at(-1)!;
    beforeEach(() => vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://media.example'));
    afterEach(() => vi.unstubAllEnvs());

    it('what is kept of a bundle gives the targets the bundle gave', () => {
      const kept = releaseEntries(previous);
      expect(kept.entries.news).toEqual([
        { id: E1, slug: 'a', sortAt: '2026-03-01T00:00:00.000Z' },
        { id: E2, slug: 'b', sortAt: '2026-02-01T00:00:00.000Z' },
      ]);
      expect(liveTargets(module, { bundle: current, previousBundle: kept, requests }, MEDIA)).toEqual(liveTargets(module, { bundle: current, previousBundle: previous, requests }, MEDIA));
    });

    it('nothing kept: a check that asks for it fails, and no withdrawal passes, not even one no site ever had', () => {
      const all = liveTargets(module, { bundle: current, previousBundle: 'gone', requests: [...requests, { id: 'q3', entryId: E3, action: 'unpublish', wasDelivered: false }] }, MEDIA);
      expect(all.map((t) => [t.entryId, t.failure])).toEqual([
        [E1, 'checks_failed'],
        [E2, 'withdrawal_unchecked'],
        [E3, 'withdrawal_unchecked'],
      ]);
      const blind = { ...module, site: { news: { path: (e: SiteEntry) => `/n/${e.slug}`, checks: () => [{ path: '/n', expect: 'present' }] } } } as unknown as ModuleManifest;
      expect(liveTargets(blind, { bundle: current, previousBundle: 'gone', requests: [requests[0]!] }, MEDIA)[0]).toMatchObject({ failure: null, checks: [{ path: '/n', expect: 'present' }] });
    });

    it('a withdrawal is then confirmed by the checks its own delivery stored, on that site', async () => {
      const stored = { withdrawals: [{ entryId: E2, requestIds: ['q2'], checks: [{ path: '/n/b', expect: 'absent' as const }, { path: '/n', expect: 'absent' as const }], ownPath: '/n/b' }], withdrawn: [] };
      const release = retry('gone', { requests: [requests[1]!], storedWithdrawals: new Map([['s', stored]]) });
      await confirmRelease(withSites, release, clock, new Set(['s']));
      expect(last()).toMatchObject({ p_live_status: 'ok', p_error: null });
      expect([site.hits('/n/b') > 0, site.hits('/n') > 0]).toEqual([true, true]);

      // Still on the site: the same checks miss, and are stored as they were.
      site.pages.set('/n/b', { status: 200, html: html(releaseMeta(2), entryMarker(E2, 'h-' + E2)) });
      await confirmRelease(withSites, release, clock, new Set(['s']));
      expect(last()).toMatchObject({ p_live_status: 'not_confirmed', p_error: { withdrawals: stored.withdrawals, withdrawn: [] } });
    });

    it('without stored checks it stays unconfirmed, with nothing fetched for it', async () => {
      const unchecked = { withdrawals: [{ entryId: E2, requestIds: ['q2'], checks: [], ownPath: null, unchecked: true as const }], withdrawn: [] };
      for (const storedWithdrawals of [new Map(), new Map([['s', unchecked]])]) {
        await confirmRelease(withSites, retry('gone', { requests: [requests[1]!], storedWithdrawals }), clock, new Set(['s']));
        expect(last()).toMatchObject({ p_live_status: 'not_confirmed', p_error: { failures: [{ entryId: E2, reason: 'withdrawal_unchecked' }] } });
      }
      expect(site.hits('/n')).toBe(0);
    });

    it('one the site was already shown without stays confirmed', async () => {
      await confirmRelease(withSites, retry('gone', { requests: [requests[1]!], storedWithdrawals: new Map([['s', { withdrawals: [], withdrawn: [E2] }]]) }), clock, new Set(['s']));
      expect(last()).toMatchObject({ p_live_status: 'ok' });
    });
  });

  it('liveTargets marks a withdrawal it can check, and nothing else', () => {
    const targets = liveTargets(
      module,
      {
        bundle: current,
        previousBundle: previous,
        requests: [
          { id: 'q1', entryId: E1, action: 'publish', wasDelivered: true },
          { id: 'q2', entryId: E2, action: 'unpublish', wasDelivered: true },
          { id: 'q3', entryId: E3, action: 'unpublish', wasDelivered: false },
        ],
      },
      MEDIA,
    );
    expect(targets.map((t) => [t.entryId, t.withdrawal ?? false])).toEqual([
      [E1, false],
      [E2, true],
      [E3, true],
    ]);
    const still = liveTargets(module, { bundle: current, previousBundle: previous, requests: [{ id: 'q4', entryId: E1, action: 'unpublish', wasDelivered: true }] }, MEDIA);
    expect(still[0]).toMatchObject({ failure: 'still_published' });
    expect(still[0]!.withdrawal ?? false).toBe(false);
  });

  it('a miss stores the withdrawals the site did not confirm, those it did, and whether anything else missed', async () => {
    const targets = liveTargets(
      module,
      {
        bundle: bundle(3, []),
        previousBundle: bundle(2, [entry(E1, 'a', null), entry(E2, 'b', null)]),
        requests: [
          { id: 'u1', entryId: E1, action: 'unpublish', wasDelivered: true },
          { id: 'u2', entryId: E2, action: 'unpublish', wasDelivered: true },
        ],
      },
      MEDIA,
    );
    site.pages.set('/n/a', { status: 200, html: entryMarker(E1, 'h') }); // E1 still on the site; E2's page is gone

    expect(await confirmSite(db, { ...release, bundle: bundle(3, []), previousBundle: null, requests: [] }, workerSite(), targets, clock)).toBe('not_confirmed');

    expect(errors().at(-1)).toMatchObject({
      code: 'live_not_confirmed',
      withdrawals: [{ entryId: E1, requestIds: ['u1'], checks: [{ path: '/n/a', expect: 'absent' }, { path: '/n', expect: 'absent' }], ownPath: '/n/a' }],
      withdrawn: [E2],
      withdrawals_others: false,
    });
  });

  it('a publish that missed beside a confirmed withdrawal: nothing left to check, the others flagged', async () => {
    const targets: LiveTarget[] = [
      { entryId: E1, requestIds: ['p1'], failure: 'delivery_failed', checks: [], ownPath: '', contentHash: null, mediaUrls: [] },
      { entryId: E2, requestIds: ['u2'], failure: null, checks: [{ path: '/n/b', expect: 'absent' }], ownPath: '/n/b', contentHash: null, mediaUrls: [], withdrawal: true },
    ];
    await confirmSite(db, { ...release, bundle: bundle(3, []), previousBundle: null, requests: [] }, workerSite(), targets, clock);
    expect(errors().at(-1)).toMatchObject({ withdrawals: [], withdrawn: [E2], withdrawals_others: true });
  });

  it('a failed notification stores every withdrawal as unconfirmed', async () => {
    site.pages.set('/api/revalidate', { status: 500 });
    const targets: LiveTarget[] = [{ ...gone(E2), failure: null, contentHash: null, mediaUrls: [], withdrawal: true }];
    await confirmSite(db, { ...release, bundle: bundle(3, []), previousBundle: null, requests: [] }, workerSite(), targets, clock);
    expect(errors()).toEqual([{ code: 'notify_failed', status: 500, withdrawals: [gone(E2)], withdrawals_others: false }]);
  });

  it('a release without withdrawals keeps the error as it was', async () => {
    site.pages.set('/api/revalidate', { status: 500 });
    await confirmSite(db, { ...release, bundle: bundle(3, []), previousBundle: null, requests: [] }, workerSite(), [], clock);
    expect(errors()).toEqual([{ code: 'notify_failed', status: 500 }]);
  });

  it('confirmWithdrawals: tells the site about the latest release, checks only the stored paths, and records live ok', async () => {
    expect(await confirmWithdrawals(db, release, workerSite(), state(), clock)).toBe('ok');

    const webhook = site.requests.find((r) => r.path === '/api/revalidate')!;
    expect(JSON.parse(webhook.body.toString())).toEqual({ tenant: 'prufa', release: 18 });
    expect(new Set(site.requests.filter((r) => r.method === 'GET').map((r) => r.path))).toEqual(new Set([`/n/${E1}`, '/n']));
    expect(recorded.map((r) => [r.p_release_id, r.p_notify_status, r.p_live_status, r.p_error])).toEqual([
      ['rel-17', 'ok', null, null],
      ['rel-17', null, 'ok', null],
    ]);
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it('confirmWithdrawals: every withdrawal confirmed but a publish of the release missed: not recorded live, nothing left to check', async () => {
    expect(await confirmWithdrawals(db, release, workerSite(), state({ others: true, withdrawn: [E3] }), clock)).toBe('not_confirmed');
    expect(errors().at(-1)).toEqual({ code: 'live_not_confirmed', failures: [], withdrawals: [], withdrawn: [E3, E1] });
    expect(recorded.at(-1)).toMatchObject({ p_live_status: 'not_confirmed' });
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it('confirmWithdrawals: a miss within the hour keeps the entry pending and raises nothing', async () => {
    site.pages.set(`/n/${E1}`, { status: 200, html: entryMarker(E1, 'h') });
    expect(await confirmWithdrawals(db, release, workerSite(), state({ pending: [gone(E1), gone(E2)] }), clock)).toBe('not_confirmed');
    expect(errors().at(-1)).toMatchObject({ code: 'live_not_confirmed', withdrawals: [gone(E1)], withdrawn: [E2] });
    expect(errors().at(-1)).not.toHaveProperty('withdrawal_alerted');
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it('confirmWithdrawals: a miss after the hour raises the alert once and marks it on the delivery', async () => {
    site.pages.set(`/n/${E1}`, { status: 200, html: entryMarker(E1, 'h') });
    await confirmWithdrawals(db, release, workerSite(), state({ hourOver: true }), clock);
    expect(errors().at(-1)).toMatchObject({ withdrawals: [gone(E1)], withdrawal_alerted: '2026-11-03T12:00:00.000Z' });
    expect(mocks.alert.mock.calls).toEqual([['delivery.withdrawal_unconfirmed', { tenantId: 't', releaseId: 'rel-17', number: 17, siteId: 's' }]]);

    mocks.alert.mockClear();
    await confirmWithdrawals(db, release, workerSite(), state({ hourOver: true, alerted: true }), clock);
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  // Review item 3: nothing can prove these, so they miss until the alert, which the database stops at.
  it('confirmWithdrawals: a withdrawal with nothing to check never passes, runs no check, and alerts after the hour', async () => {
    const unchecked: StoredWithdrawal = { entryId: E1, requestIds: ['u1'], checks: [], ownPath: '', unchecked: true };
    expect(await confirmWithdrawals(db, release, workerSite(), state({ pending: [unchecked], others: true }), clock)).toBe('not_confirmed');
    expect(errors().at(-1)).toMatchObject({ failures: [{ entryId: E1, path: '', reason: 'withdrawal_unchecked' }], withdrawals: [unchecked] });
    expect(mocks.alert).not.toHaveBeenCalled();

    await confirmWithdrawals(db, release, workerSite(), state({ pending: [unchecked], others: true, hourOver: true }), clock);
    expect(errors().at(-1)).toMatchObject({ withdrawal_alerted: '2026-11-03T12:00:00.000Z' });
    expect(mocks.alert.mock.calls).toEqual([['delivery.withdrawal_unconfirmed', { tenantId: 't', releaseId: 'rel-17', number: 17, siteId: 's' }]]);
    expect(site.requests.filter((r) => r.method === 'GET')).toEqual([]);
  });

  // Review item 4: repeatedly killed runs recorded no miss, so the bound ends them here.
  it('confirmWithdrawals: past the 24 hours it ends the delivery and alerts, with no notification and no check', async () => {
    await confirmWithdrawals(db, release, workerSite(), state({ expired: true, hourOver: true }), clock);
    expect(site.requests).toEqual([]);
    expect(recorded.map((r) => [r.p_notify_status, r.p_live_status])).toEqual([[null, 'not_confirmed']]);
    expect(errors().at(-1)).toMatchObject({ code: 'live_not_confirmed', withdrawals: [gone(E1)], withdrawal_alerted: '2026-11-03T12:00:00.000Z' });
    expect(mocks.alert.mock.calls).toEqual([['delivery.withdrawal_unconfirmed', { tenantId: 't', releaseId: 'rel-17', number: 17, siteId: 's' }]]);

    mocks.alert.mockClear();
    await confirmWithdrawals(db, release, workerSite(), state({ expired: true, hourOver: true, alerted: true }), clock);
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it('confirmWithdrawals: the check passing after the hour raises nothing', async () => {
    expect(await confirmWithdrawals(db, release, workerSite(), state({ hourOver: true }), clock)).toBe('ok');
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it('confirmWithdrawals: retries that run out raise the withdrawal alert unless it was raised already', async () => {
    site.pages.set(`/n/${E1}`, { status: 200, html: entryMarker(E1, 'h') });
    schedule = [{ notify_attempts: 12, next_attempt_at: null, retries_exhausted: true }];
    await confirmWithdrawals(db, release, workerSite(), state({ hourOver: true, alerted: true }), clock);
    expect(mocks.alert).not.toHaveBeenCalled();
    // A delivery never alerted (its marker could not be written): the exhaustion raises it.
    await confirmWithdrawals(db, release, workerSite(), state({ hourOver: false }), clock);
    expect(mocks.alert.mock.calls).toEqual([['delivery.withdrawal_unconfirmed', { tenantId: 't', releaseId: 'rel-17', number: 17, siteId: 's' }]]);
    expect(mocks.alert.mock.calls.flat()).not.toContain('delivery.retries_exhausted');
  });

  it('confirmWithdrawals: a failed notification after the hour is unconfirmed too: one alert', async () => {
    site.pages.set('/api/revalidate', { status: 503 });
    expect(await confirmWithdrawals(db, release, workerSite(), state({ hourOver: true }), clock)).toBe('notify_failed');
    expect(errors()).toEqual([{ code: 'notify_failed', status: 503, withdrawals: [gone(E1)], withdrawal_alerted: '2026-11-03T12:00:00.000Z' }]);
    expect(mocks.alert).toHaveBeenCalledTimes(1);
  });

  it('markWithdrawalAlerted: the mark of its own, or an annotation with neither status on a database without it', async () => {
    const asked: unknown[] = [];
    const withMark = { rpc: async (fn: string, args: unknown) => (asked.push([fn, args]), { data: true, error: null }) } as unknown as SupabaseClient;
    await markWithdrawalAlerted(withMark, 'rel-17', 's', clock);
    expect(asked).toEqual([['worker_mark_withdrawal_alerted', { p_release_id: 'rel-17', p_site_id: 's', p_now: '2026-11-03T12:00:00.000Z' }]]);

    const without = {
      rpc: async (fn: string, args: Record<string, unknown>) =>
        fn === 'worker_mark_withdrawal_alerted' ? { data: null, error: { code: 'PGRST202', message: 'no function' } } : db.rpc(fn, args),
    } as unknown as SupabaseClient;
    await markWithdrawalAlerted(without, 'rel-17', 's', clock);
    expect(recorded).toEqual([
      { p_release_id: 'rel-17', p_site_id: 's', p_notify_status: null, p_live_status: null, p_error: { withdrawal_alerted: '2026-11-03T12:00:00.000Z' }, p_now: '2026-11-03T12:00:00.000Z' },
    ]);
  });
});

// R13 (docs-1.0:docs/king/OPEN-ISSUES.md): a worker that delivered a release builds again while committed
// requests remain in no release, at most MAX_FOLLOW_ON_BUILDS times and only while the run has
// time. The builds go through deliverTenant, so the fake build here is buildRelease's.
describe('followOnBuilds (R13)', () => {
  const NOW = 1_800_000_000_000;
  /** What happened, in order: `check <tenant>` per database question, `build <tenant>` per build. */
  const calls: string[] = [];
  /** The database's answers to worker_has_unreleased_commits, in order (false once they run out). */
  let unreleased: Array<boolean | Error>;
  /** The builds' outcomes, in order ('delivered' once they run out); an Error is thrown. */
  let builds: Array<'delivered' | 'busy' | 'failed' | Error>;
  /** How far each build moves the clock (ms). */
  let buildMs: number;
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'worker_has_unreleased_commits') {
        calls.push(`check ${String(args.p_tenant_id)}`);
        const next = unreleased.shift() ?? false;
        return next instanceof Error ? { data: null, error: { code: '08006', message: next.message } } : { data: next, error: null };
      }
      return { data: fn === 'worker_sites' ? [] : null, error: null };
    },
  } as unknown as SupabaseClient;
  const delivered = (n: number) => ({
    status: 'delivered' as const,
    releaseId: `rel-${n}`,
    number: n,
    omitted: [],
    bundle: bundle(n, []),
    previousBundle: null,
    requests: [],
  });
  const first = delivered(10);
  const withTime = (ms: number) => ({ runDeadline: NOW + ms, pollMs: 20 });
  let error: ReturnType<typeof vi.spyOn>;
  let info: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    calls.length = 0;
    unreleased = [];
    builds = [];
    buildMs = 2_000;
    let n = 10;
    mocks.buildRelease = async (tenantId, options) => {
      calls.push(`build ${tenantId}`);
      expect(options.db).toBe(db);
      vi.setSystemTime(Date.now() + buildMs);
      const next = builds.shift() ?? 'delivered';
      if (next instanceof Error) throw next;
      return next === 'delivered' ? delivered(++n) : { status: next, omitted: [] };
    };
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
    info = vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => {
    mocks.buildRelease = undefined;
    error.mockRestore();
    info.mockRestore();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('builds once more while committed requests remain in no release, and stops when none do', async () => {
    unreleased = [true, false];
    await followOnBuilds(db, 't', first, withTime(300_000));
    expect(calls).toEqual(['check t', 'build t', 'check t']);
    expect(info).toHaveBeenCalledWith('[cms-worker] follow-on build', { tenant: 't', attempt: 1 });
  });

  it('builds nothing when nothing is unreleased', async () => {
    await followOnBuilds(db, 't', first, withTime(300_000));
    expect(calls).toEqual(['check t']);
  });

  it('builds at most MAX_FOLLOW_ON_BUILDS (3) times in one run, however much stays unreleased', async () => {
    expect(MAX_FOLLOW_ON_BUILDS).toBe(3);
    unreleased = Array.from({ length: 10 }, () => true);
    await followOnBuilds(db, 't', first, withTime(300_000));
    expect(calls).toEqual(['check t', 'build t', 'check t', 'build t', 'check t', 'build t']);
  });

  describe('the run deadline', () => {
    it('without one, nothing is asked or built', async () => {
      unreleased = [true];
      await followOnBuilds(db, 't', first, { pollMs: 20 });
      expect(calls).toEqual([]);
    });

    it(`with less than ${FOLLOW_ON_MIN_REMAINING_MS / 1000} s left, nothing is asked or built, and the stop is logged`, async () => {
      expect(FOLLOW_ON_MIN_REMAINING_MS).toBe(180_000);
      unreleased = [true];
      await followOnBuilds(db, 't', first, withTime(FOLLOW_ON_MIN_REMAINING_MS - 1));
      expect(calls).toEqual([]);
      expect(info).toHaveBeenCalledWith('[cms-worker] follow-on build skipped: too little time left in the run', {
        tenant: 't',
        attempt: 1,
        remainingMs: FOLLOW_ON_MIN_REMAINING_MS - 1,
      });
    });

    it('with exactly the minimum left, it goes ahead', async () => {
      unreleased = [true];
      buildMs = 0;
      await followOnBuilds(db, 't', first, withTime(FOLLOW_ON_MIN_REMAINING_MS));
      expect(calls).toEqual(['check t', 'build t', 'check t']);
    });

    it('is read again before each build: one that used up the time stops the next', async () => {
      unreleased = [true, true, true];
      buildMs = 60_000;
      await followOnBuilds(db, 't', first, withTime(FOLLOW_ON_MIN_REMAINING_MS + 50_000));
      expect(calls).toEqual(['check t', 'build t']);
    });
  });

  it('a busy build stops: another worker’s build carries the requests, and it follows on itself', async () => {
    unreleased = [true, true];
    builds = ['busy'];
    await followOnBuilds(db, 't', first, withTime(300_000));
    expect(calls).toEqual(['check t', 'build t']);
  });

  it('a failed build stops: the sweep rebuilds on its schedule', async () => {
    unreleased = [true, true];
    builds = ['failed'];
    await followOnBuilds(db, 't', first, withTime(300_000));
    expect(calls).toEqual(['check t', 'build t']);
  });

  it('a database error is logged, not thrown, and nothing is built', async () => {
    unreleased = [new Error('connection failure')];
    await expect(followOnBuilds(db, 't', first, withTime(300_000))).resolves.toBeUndefined();
    expect(calls).toEqual(['check t']);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toContain('[cms-worker] follow-on build');
  });

  it('a build that throws is logged, not thrown, and stops', async () => {
    unreleased = [true, true];
    builds = [new Error('boom')];
    await expect(followOnBuilds(db, 't', first, withTime(300_000))).resolves.toBeUndefined();
    expect(calls).toEqual(['check t', 'build t']);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it.each(['busy', 'failed'] as const)('a first build that is %s starts nothing', async (status) => {
    unreleased = [true];
    await followOnBuilds(db, 't', { status, omitted: [] }, withTime(300_000));
    expect(calls).toEqual([]);
  });
});
