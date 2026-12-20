// The sweep's checks of the proofs (proof-checks.ts; decision 107; spec §7.4), with a fake database, a
// fake delivery bucket and a fake site: what each outcome is recorded as, against which release, and
// that the step never fails the sweep, alerts or resends. The database side is in 130_site_proofs and
// site-proofs.integration.test.ts.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModuleManifest, ReleaseView, SiteEntry } from '@litljomi/cms-schema';
import type { Bundle, BundleEntry } from '@litljomi/cms-sdk';
import type { SupabaseClient } from '../../../lib/supabase/types';
import { entryMarker, html, startFakeSite, type FakeSite } from './fake-site';

const mocks = vi.hoisted(() => ({ alert: vi.fn(async () => {}), module: { current: undefined as unknown } }));
vi.mock('../alerts', () => ({ alert: mocks.alert }));
vi.mock('@/modules/registry', () => ({ getModule: (slug: string) => (slug === 'prufa' ? mocks.module.current : undefined) }));

const { checkProofs, openLostProofs, PROOFS_PER_SWEEP } = await import('../proof-checks');

const id = (x: string) => `${x.repeat(8)}-1111-4111-8111-111111111111`;
const [A, B, C, P1, P2] = ['a', 'b', 'c', 'd', 'e'].map(id) as [string, string, string, string, string];
const TOKEN = '2026-12-20T12:00:00.000001+00:00';

const module = {
  tenant: 'prufa',
  types: [
    { name: 'news', orderBy: 'date' },
    { name: 'partner', orderBy: 'manual' },
    { name: 'setting', orderBy: 'title' },
  ],
  site: {
    news: {
      path: (e: SiteEntry) => `/n/${e.slug}`,
      // Depends on the release: the first one is on the home page too.
      checks(e: SiteEntry, release: ReleaseView) {
        if (e.slug === 'throws') throw new Error('module bug');
        return [{ path: `/n/${e.slug}`, expect: 'present' }, ...(release.entries('news')[0]?.id === e.id ? [{ path: '/', expect: 'present' }] : [])];
      },
    },
    partner: { checks: () => [{ path: '/p', expect: 'present' }], ordered: (r: ReleaseView) => [{ path: '/p', ids: r.entries('partner').map((e) => e.id) }] },
  },
} as unknown as ModuleManifest;

let site: FakeSite;
const entry = (entryId: string, slug: string | null, sortAt: string | null = null, data: Record<string, unknown> = {}): BundleEntry => ({
  id: entryId,
  revisionId: 'r',
  contentHash: 'h-' + entryId,
  slug,
  title: slug,
  sortAt,
  firstPublishedAt: 'x',
  lastPublishedAt: 'x',
  schemaVersion: 1,
  data,
});
const release = (n: number, entries: Record<string, BundleEntry[]>): Bundle => ({ format: 1, tenant: 'prufa', release: n, generatedAt: 'x', entries });

const base = {
  tenant_id: 't',
  tenant_slug: 'prufa',
  site_id: 's',
  release_id: 'rel-3',
  release_number: 3,
  attempts: 0,
  claimed_at: TOKEN,
  current_release_id: 'rel-5',
  current_release_number: 5,
  bundle_path: 'prufa/releases/5.json',
  previous_bundle_path: 'prufa/releases/4.json',
};
const present = (entryId: string, hash = 'h-' + entryId) => ({ ...base, kind: 'entry', entry_id: entryId, expect: 'present', content_hash: hash, absent_checks: null });
const second = (entryId: string, hash = 'h-' + entryId) => ({ ...base, kind: 'second', entry_id: entryId, expect: 'present', content_hash: hash });
const absent = (entryId: string, checks: unknown) => ({ ...base, kind: 'entry', entry_id: entryId, expect: 'absent', content_hash: null, absent_checks: checks });
const order = (ids: string[], type = 'partner') => ({ ...base, kind: 'order', type, pages: [{ ids, path: '/p' }] });

let claims: unknown[] = [];
let lost: unknown[] = [];
/** What the database kept of the release before, once its bundle is gone (api.worker_previous_entries). */
let previousEntries: unknown[] = [];
const GONE = id('f');
let objects = new Map<string, unknown>();
let failing: Record<string, { code: string; message: string }> = {};
const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
const db = {
  storage: {
    from: () => ({
      download: async (path: string) => (objects.has(path) ? { data: new Blob([JSON.stringify(objects.get(path))]), error: null } : { data: null, error: new Error(`no ${path}`) }),
    }),
  },
  rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    if (failing[fn]) return { data: null, error: failing[fn], status: 400 };
    if (fn === 'worker_claim_proofs') return { data: claims, error: null };
    if (fn === 'worker_releases_to_open') return { data: lost, error: null };
    if (fn === 'worker_previous_entries') return { data: previousEntries, error: null };
    if (fn === 'worker_record_second_look') return { data: [{ second_status: args.p_outcome, retried: false }], error: null };
    if (fn === 'worker_sites') return { data: [{ id: 's', base_url: site.origin, revalidate_url: `${site.origin}/api/revalidate`, webhook_secrets: ['x'] }], error: null };
    return { data: [{ status: 'x', attempts: 1 }], error: null };
  },
} as unknown as SupabaseClient;
const records = () => calls.filter((c) => c.fn.startsWith('worker_record')).map((c) => c.args);
const outcomes = () => Object.fromEntries(records().map((a) => [(a.p_entry_id ?? a.p_type) as string, a.p_outcome]));
const errorOf = (key: string) => records().find((a) => (a.p_entry_id ?? a.p_type) === key)?.p_error;
const show = (path: string, ...markers: Array<[string, string]>) => site.pages.set(path, { status: 200, html: html('', markers.map(([i, h]) => entryMarker(i, h)).join('')) });

const fast = { pollMs: 20, timeoutMs: 120, now: () => Date.UTC(2026, 11, 20, 12) };

beforeAll(async () => {
  site = await startFakeSite();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', site.origin);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await site.close();
});
beforeEach(() => {
  mocks.module.current = module;
  calls.length = 0;
  claims = [];
  lost = [];
  previousEntries = [];
  failing = {};
  site.pages.clear();
  site.requests.length = 0;
  site.handler = null;
  mocks.alert.mockClear();
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  objects = new Map<string, unknown>([
    ['prufa/current.json', { format: 1, tenant: 'prufa', release: 5, bundle: 'releases/5.json', generatedAt: 'x' }],
    [
      'prufa/releases/5.json',
      release(5, { news: [entry(A, 'a', '2026-02-01'), entry(B, 'b', '2026-01-01')], setting: [entry(C, null)], partner: [entry(P1, null), entry(P2, null)] }),
    ],
    ['prufa/releases/4.json', release(4, {})],
  ]);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('an entry expected on the site', () => {
  it('is checked as the release the pointer names declares it, and confirmed under its claim', async () => {
    claims = [present(A), present(B)];
    show('/n/a', [A, 'h-' + A]);
    show('/', [A, 'h-' + A]);
    show('/n/b', [B, 'h-' + B]);
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [A]: 'confirmed', [B]: 'confirmed' });
    // The newest is on the home page in this release, so it was looked for there.
    expect(site.hits('/')).toBe(1);
    expect(records().find((a) => a.p_entry_id === A)).toEqual({
      p_site_id: 's',
      p_entry_id: A,
      p_claimed_at: TOKEN,
      p_release_id: 'rel-3',
      p_content_hash: 'h-' + A,
      p_outcome: 'confirmed',
      p_error: null,
      p_now: '2026-12-20T12:00:00.000Z',
    });
    expect(calls[0]).toEqual({ fn: 'worker_claim_proofs', args: { p_now: '2026-12-20T12:00:00.000Z', p_limit: PROOFS_PER_SWEEP } });
  });

  it('misses on the old hash, with the failures stored, and nothing is sent again', async () => {
    claims = [present(B)];
    show('/n/b', [B, 'old']);
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [B]: 'missed' });
    expect(errorOf(B)).toEqual({ code: 'live_not_confirmed', failures: [{ path: '/n/b', reason: 'stale_hash' }] });
    expect(site.requests.filter((r) => r.method !== 'GET')).toEqual([]);
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it('is outdated when the release holds another hash, or not the entry at all: nothing is fetched', async () => {
    claims = [present(A, 'an older hash'), present(id('f'))];
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [A]: 'outdated', [id('f')]: 'outdated' });
    expect(site.requests).toEqual([]);
  });

  it('nothing_checked when no page is checked for its type, never confirmed', async () => {
    claims = [present(C)];
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [C]: 'nothing_checked' });
  });

  it('a module that throws is a miss: a check that can’t be made confirms nothing', async () => {
    objects.set('prufa/releases/5.json', release(5, { news: [entry(A, 'throws')] }));
    claims = [present(A)];
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [A]: 'missed' });
    expect(errorOf(A)).toEqual({ code: 'checks_failed' });
  });

  it('entries on one page share its fetch', async () => {
    claims = [present(P1), present(P2), order([P1, P2])];
    show('/p', [P1, 'h-' + P1], [P2, 'h-' + P2]);
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [P1]: 'confirmed', [P2]: 'confirmed', partner: 'confirmed' });
    expect(site.hits('/p')).toBe(1);
  });
});

describe('an entry expected gone', () => {
  const GONE = id('f');
  const stored = { checks: [{ path: '/n/f', expect: 'absent' }, { path: '/n', expect: 'absent' }], ownPath: '/n/f' };

  it('is confirmed by its stored checks: its own page 404, the others without it', async () => {
    claims = [absent(GONE, stored)];
    show('/n', [A, 'h']);
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [GONE]: 'confirmed' });
  });

  it('misses while a page still shows it, whatever its hash', async () => {
    claims = [absent(GONE, stored)];
    show('/n', [GONE, 'any']);
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [GONE]: 'missed' });
  });

  it('is never confirmed without checks: unchecked misses, and an entry no page was checked for is nothing_checked', async () => {
    claims = [absent(GONE, { checks: [], ownPath: null, unchecked: true }), absent(id('9'), { checks: [], ownPath: null })];
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [GONE]: 'missed', [id('9')]: 'nothing_checked' });
    expect(errorOf(GONE)).toEqual({ code: 'withdrawal_unchecked' });
  });

  it('is outdated once the release holds it again', async () => {
    claims = [absent(A, stored)];
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [A]: 'outdated' });
  });
});

describe('an order', () => {
  it('is missed when the page shows another, with the reason', async () => {
    claims = [order([P1, P2])];
    show('/p', [P2, 'h'], [P1, 'h']);
    // A window a busy machine can't use up before the first look: that would end as `timeout`.
    await checkProofs(db, { ...fast, timeoutMs: 1_000 });
    expect(outcomes()).toEqual({ partner: 'missed' });
    expect(errorOf('partner')).toEqual({ code: 'live_not_confirmed', failures: [{ path: '/p', reason: 'order_differs' }] });
  });

  it('is outdated when the release declares other sequences than the proof, whatever the page shows', async () => {
    claims = [order([P2, P1])];
    show('/p', [P2, 'h'], [P1, 'h']);
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ partner: 'outdated' });
  });

  it('nothing_checked when the module declares no ordered page for the type', async () => {
    claims = [order([], 'news')];
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ news: 'nothing_checked' });
  });
});

describe('a second look at what a delivery proved', () => {
  const looks = () => vi.mocked(console.info).mock.calls.filter((c) => c[0] === '[cms-worker] second look').map((c) => c[1]);

  it('fetches each page once, by itself, and records apart from the proof', async () => {
    claims = [second(A)];
    show('/n/a', [A, 'h-' + A]);
    show('/', [A, 'h-' + A]);
    await checkProofs(db, fast);
    expect(records().map((a) => a.p_outcome)).toEqual(['confirmed']);
    expect(calls.map((c) => c.fn)).not.toContain('worker_record_proof');
    expect([site.hits('/n/a'), site.hits('/')]).toEqual([1, 1]);
    expect(looks()).toEqual([{ tenant: 'prufa', release: 3, siteId: 's', entryId: A, agrees: true, retried: false }]);
  });

  it('a page that comes right only on a later request is a miss: one look is one look', async () => {
    claims = [second(B)];
    let served = 0;
    site.pages.set('/n/b', () => ({ status: 200, html: html('', entryMarker(B, ++served === 1 ? 'old' : 'h-' + B)) }));
    await checkProofs(db, fast);
    expect(served).toBe(1);
    expect(records()).toEqual([expect.objectContaining({ p_entry_id: B, p_outcome: 'missed', p_error: { code: 'live_not_confirmed', failures: [{ path: '/n/b', reason: 'stale_hash' }] } })]);
    expect(looks()).toEqual([expect.objectContaining({ entryId: B, agrees: false })]);
  });

  it('when the release holds other content by now, no look is made and none is recorded', async () => {
    claims = [second(A, 'an older hash')];
    await checkProofs(db, fast);
    expect(records().map((a) => a.p_outcome)).toEqual(['moved']);
    expect(site.requests).toEqual([]);
    expect(looks()).toEqual([]);
  });

  it('is put off when no look could be made', async () => {
    claims = [second(A)];
    objects.delete('prufa/current.json');
    await checkProofs(db, fast);
    expect(records().map((a) => a.p_outcome)).toEqual(['released']);
  });
});

describe('openLostProofs', () => {
  const release5 = { release_id: 'rel-5', tenant_slug: 'prufa', release_number: 5, bundle_path: 'prufa/releases/5.json', previous_bundle_path: 'prufa/releases/4.json' };

  it('opens a release from its bundles, as the delivery would have', async () => {
    lost = [release5];
    await openLostProofs(db, fast);
    expect(calls[0]).toEqual({ fn: 'worker_releases_to_open', args: { p_now: '2026-12-20T12:00:00.000Z' } });
    // It doesn't know what the release carried, so what it may have sent again is asked for too.
    expect(calls[1]).toEqual({ fn: 'worker_prove_again', args: { p_release_id: 'rel-5' } });
    expect(calls[2]).toEqual({ fn: 'worker_open_proofs', args: { p_release_id: 'rel-5', p_absent: [], p_orders: [{ type: 'partner', pages: [{ path: '/p', ids: [P1, P2] }] }] } });
  });

  it('opens one whose earlier bundle expiry has deleted, from what was kept of it', async () => {
    lost = [release5];
    objects.delete('prufa/releases/4.json');
    previousEntries = [{ bundle_path: null, entries: { news: [{ id: GONE, slug: 'farin', sortAt: null }] }, withdrawals: {} }];
    await openLostProofs(db, fast);
    const opened = calls.find((c) => c.fn === 'worker_open_proofs');
    expect((opened?.args.p_absent as Array<{ entry_id: string }>).map((x) => x.entry_id)).toEqual([GONE]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('one that can’t be read holds up no other, and nothing is thrown', async () => {
    lost = [{ ...release5, release_id: 'rel-9', release_number: 9, bundle_path: 'prufa/releases/9.json' }, release5];
    await expect(openLostProofs(db, fast)).resolves.toBeUndefined();
    expect(calls.filter((c) => c.fn === 'worker_open_proofs').map((c) => c.args.p_release_id)).toEqual(['rel-5']);
    expect(console.error).toHaveBeenCalledTimes(1);
    failing = { worker_releases_to_open: { code: 'PGRST202', message: 'x' } };
    await expect(openLostProofs(db, fast)).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalledTimes(1);
  });
});

describe('the step', () => {
  it('a check that can’t be made is a miss with its reason, so it is put off and ends: the pointer names another release, or can’t be read', async () => {
    claims = [present(A), order([P1, P2])];
    objects.set('prufa/current.json', { format: 1, tenant: 'prufa', release: 6, bundle: 'releases/6.json', generatedAt: 'x' });
    await checkProofs(db, fast);
    expect(outcomes()).toEqual({ [A]: 'missed', partner: 'missed' });
    expect(errorOf(A)).toEqual({ code: 'pointer_moved' });

    calls.length = 0;
    objects.delete('prufa/current.json');
    await expect(checkProofs(db, fast)).resolves.toBeUndefined();
    expect(outcomes()).toEqual({ [A]: 'missed', partner: 'missed' });
    expect(errorOf('partner')).toEqual({ code: 'release_unreadable' });
    expect(console.error).toHaveBeenCalled();
    expect(site.requests).toEqual([]);
  });

  it.each([
    ['worker_claim_proofs', 'PGRST202'],
    ['worker_claim_proofs', '57014'],
    ['worker_record_proof', 'PGRST202'],
    ['worker_sites', '57014'],
  ])('%s failing with %s is logged, and neither thrown nor alerted', async (fn, code) => {
    claims = [present(B)];
    failing = { [fn]: { code, message: 'x' } };
    await expect(checkProofs(db, fast)).resolves.toBeUndefined();
    expect(mocks.alert).not.toHaveBeenCalled();
    expect(vi.mocked(console.error).mock.calls.length + vi.mocked(console.warn).mock.calls.length).toBeGreaterThan(0);
  });

  it('is skipped with too little time left in the run', async () => {
    await checkProofs(db, { ...fast, runDeadline: Date.now() + 20_000 });
    expect(calls).toEqual([]);
  });
});
