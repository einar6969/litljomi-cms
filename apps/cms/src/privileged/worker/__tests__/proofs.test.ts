// The delivery's side of the proofs (proofs.ts; decision 107; spec §7.4), with a fake database: what
// is opened for a release, what a delivery's outcomes record and how they are compared with its live
// status, and that nothing here ever reaches the delivery. The database side is in 130_site_proofs and
// site-proofs.integration.test.ts; the sweep's checks are in proof-checks.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModuleManifest, ReleaseView, SiteEntry } from '@litljomi/cms-schema';
import type { Bundle, BundleEntry } from '@litljomi/cms-sdk';
import type { SupabaseClient } from '../../../lib/supabase/types';
import { entryMarker, startFakeSite } from './fake-site';

const mocks = vi.hoisted(() => ({ module: { current: undefined as unknown }, alert: vi.fn(async () => {}) }));
vi.mock('@/modules/registry', () => ({ getModule: (slug: string) => (slug === 'prufa' ? mocks.module.current : undefined) }));
vi.mock('../alerts', () => ({ alert: mocks.alert }));

const { compareProof, openProofs, proveAgain, recordDeliveryProofs } = await import('../proofs');
const { confirmSite } = await import('../deliver');
type DeliveredRelease = import('../deliver').DeliveredRelease;
type LiveTarget = import('../deliver').LiveTarget;

const id = (x: string) => `${x.repeat(8)}-1111-4111-8111-111111111111`;
const [A, B, C, D] = ['a', 'b', 'c', 'd'].map(id) as [string, string, string, string];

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
      checks(e: SiteEntry, release: ReleaseView) {
        if (e.slug === 'throws') throw new Error('module bug');
        const expect = release.entries('news').some((x) => x.id === e.id) ? 'present' : 'absent';
        return [
          { path: `/n/${e.slug}`, expect },
          { path: '/n', expect },
        ];
      },
    },
    partner: { checks: () => [], ordered: (r: ReleaseView) => [{ path: '/p', ids: r.entries('partner').map((e) => e.id) }] },
  },
} as unknown as ModuleManifest;
mocks.module.current = module;

const entry = (entryId: string, hash: string, slug: string | null = entryId.slice(0, 1)): BundleEntry => ({
  id: entryId,
  revisionId: 'r',
  contentHash: hash,
  slug,
  title: slug,
  sortAt: null,
  firstPublishedAt: 'x',
  lastPublishedAt: 'x',
  schemaVersion: 1,
  data: {},
});
const bundle = (release: number, entries: Record<string, BundleEntry[]>): Bundle => ({ format: 1, tenant: 'prufa', release, generatedAt: 'x', entries });

type Reply = { data?: unknown; error?: { code: string; message: string } };
const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
let handlers: Record<string, (a: Record<string, unknown>) => Reply> = {};
const db = {
  rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    const reply = handlers[fn]?.(args) ?? {};
    return { data: reply.data ?? null, error: reply.error ?? null, status: reply.error ? 400 : 200 };
  },
} as unknown as SupabaseClient;
const argsOf = (fn: string) => calls.filter((c) => c.fn === fn).map((c) => c.args);

beforeEach(() => {
  calls.length = 0;
  handlers = {};
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const open = (next: Bundle, previous: Bundle | null) => openProofs(db, { releaseId: 'rel', tenantSlug: 'prufa', number: next.release, bundle: next, previousBundle: previous });

describe('openProofs', () => {
  it('names only the release for entries added and changed: the database reads those from its own record', async () => {
    await open(bundle(2, { news: [entry(A, 'h2'), entry(B, 'h1')] }), bundle(1, { news: [entry(A, 'h1')] }));
    expect(argsOf('worker_open_proofs')).toEqual([{ p_release_id: 'rel', p_absent: [], p_orders: [] }]);
  });

  it('gives the checks of every entry the release removed, computed from the bundle that held it', async () => {
    const previous = bundle(1, { news: [entry(A, 'h1'), entry(C, 'h1', 'throws')], setting: [entry(D, 'h1', null)] });
    await open(bundle(2, { news: [] }), previous);
    expect(argsOf('worker_open_proofs')[0]!.p_absent).toEqual([
      { entry_id: A, absent_checks: { checks: [{ path: '/n/a', expect: 'absent' }, { path: '/n', expect: 'absent' }], ownPath: '/n/a' } },
      // The module threw: unchecked, which can never pass.
      { entry_id: C, absent_checks: { checks: [], ownPath: null, unchecked: true } },
      // No page is checked for its type.
      { entry_id: D, absent_checks: { checks: [], ownPath: null } },
    ]);
  });

  it('gives a manually ordered type whose declared sequences changed, also when no entry did', async () => {
    await open(bundle(2, { partner: [entry(B, 'h1'), entry(A, 'h1')] }), bundle(1, { partner: [entry(A, 'h1'), entry(B, 'h1')] }));
    expect(argsOf('worker_open_proofs')).toEqual([{ p_release_id: 'rel', p_absent: [], p_orders: [{ type: 'partner', pages: [{ path: '/p', ids: [B, A] }] }] }]);
  });

  it('asks nothing for a release that changed nothing', async () => {
    const same = { news: [entry(A, 'h1')], partner: [entry(B, 'h1')] };
    await open(bundle(2, same), bundle(1, same));
    expect(calls).toEqual([]);
  });

  it('a deadlock is tried once more; nothing else is', async () => {
    const changed = [bundle(2, { news: [entry(A, 'h2')] }), bundle(1, { news: [entry(A, 'h1')] })] as const;
    handlers.worker_open_proofs = () => (calls.length === 1 ? { error: { code: '40P01', message: 'deadlock detected' } } : { data: [{ entries: 1, orders: 0 }] });
    await open(...changed);
    expect(calls).toHaveLength(2);
    expect(console.error).not.toHaveBeenCalled();

    calls.length = 0;
    handlers.worker_open_proofs = () => ({ error: { code: '57014', message: 'timeout' } });
    await open(...changed);
    expect(calls).toHaveLength(1);
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it('never throws: the function missing (the app deployed first) is a warning, anything else an error in the log', async () => {
    const changed = [bundle(2, { news: [entry(A, 'h2')] }), null] as const;
    handlers.worker_open_proofs = () => ({ error: { code: 'PGRST202', message: 'no function' } });
    await expect(open(...changed)).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.error).not.toHaveBeenCalled();
    await expect(openProofs(db, { releaseId: 'rel', tenantSlug: 'other', number: 2, bundle: changed[0], previousBundle: null })).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});

describe('proveAgain', () => {
  const again = (...actions: Array<'publish' | 'unpublish' | 'redeliver'>) =>
    proveAgain(db, { releaseId: 'rel', tenantSlug: 'prufa', number: 2, requests: actions.map((action, i) => ({ id: `q${i}`, entryId: A, action, wasDelivered: true })) });

  it('asks the database once for a release that sends something again, naming only the release, and nothing for any other', async () => {
    await again();
    await again('publish', 'unpublish');
    expect(calls).toEqual([]);
    await again('publish', 'redeliver', 'redeliver');
    expect(calls).toEqual([{ fn: 'worker_prove_again', args: { p_release_id: 'rel' } }]);
  });

  it('never throws', async () => {
    handlers.worker_prove_again = () => ({ error: { code: 'XX000', message: 'broken' } });
    await expect(again('redeliver')).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});

describe('compareProof', () => {
  const row = (status: string | null, release: number | null = 5) => ({ entry_id: A, release_number: release, status, attempts: 1 });
  it.each([
    ['ok', false, row('confirmed'), { agrees: true }],
    ['ok', false, row('nothing_checked'), { agrees: true }],
    ['not_confirmed', true, row('pending'), { agrees: true }],
    ['not_confirmed', true, row('unconfirmed'), { agrees: true }],
    // The live status is one for the whole delivery; the proof is the entry's own.
    ['not_confirmed', false, row('confirmed'), { agrees: false, reason: 'another_entry_missed' }],
    ['not_confirmed', true, row('confirmed'), { agrees: false, reason: 'proven_earlier' }],
    ['ok', false, row('pending'), { agrees: false, reason: 'not_recorded' }],
    ['ok', false, row(null, null), { agrees: null, reason: 'no_proof' }],
    ['ok', false, undefined, { agrees: null, reason: 'no_proof' }],
    ['ok', false, row('pending', 6), { agrees: null, reason: 'newer_release' }],
  ] as const)('live %s, missed %s, proof %j: %j', (live, missed, proof, expected) => {
    expect(compareProof(5, live, missed, proof)).toEqual(expected);
  });
});

describe('recordDeliveryProofs', () => {
  const delivery = { releaseId: 'rel', tenantSlug: 'prufa', number: 5, siteId: 's', live: 'ok' as const, at: '2026-12-20T12:00:00.000Z' };

  it('records every outcome in one call and logs one line per entry, ids and codes only', async () => {
    handlers.worker_record_delivery_proofs = () => ({ data: [{ entry_id: A, release_number: 5, status: 'confirmed', attempts: 1 }, { entry_id: B, release_number: null, status: null, attempts: null }] });
    await recordDeliveryProofs(db, delivery, [
      { entryId: A, contentHash: 'h', outcome: 'confirmed', error: null },
      { entryId: B, contentHash: null, outcome: 'confirmed', error: null },
    ]);
    expect(calls).toEqual([
      {
        fn: 'worker_record_delivery_proofs',
        args: {
          p_release_id: 'rel',
          p_site_id: 's',
          p_results: [
            { entry_id: A, outcome: 'confirmed', content_hash: 'h', error: null },
            { entry_id: B, outcome: 'confirmed', content_hash: null, error: null },
          ],
          p_now: '2026-12-20T12:00:00.000Z',
        },
      },
    ]);
    expect(vi.mocked(console.info).mock.calls).toEqual([
      ['[cms-worker] proof', { tenant: 'prufa', release: 5, siteId: 's', entryId: A, live: 'ok', proof: 'confirmed', agrees: true }],
      ['[cms-worker] proof', { tenant: 'prufa', release: 5, siteId: 's', entryId: B, live: 'ok', proof: null, agrees: null, reason: 'no_proof' }],
    ]);
  });

  it('asks nothing for a release without requests, and never throws', async () => {
    await recordDeliveryProofs(db, delivery, []);
    expect(calls).toEqual([]);
    handlers.worker_record_delivery_proofs = () => ({ error: { code: 'PGRST202', message: 'no function' } });
    await expect(recordDeliveryProofs(db, delivery, [{ entryId: A, contentHash: 'h', outcome: 'confirmed', error: null }])).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalledTimes(1);
  });
});

// The delivery itself is as it was: the same records, the same outcome, before anything new.
describe('confirmSite and the proofs', () => {
  const target = (entryId: string, patch: Partial<LiveTarget> = {}): LiveTarget => ({
    entryId,
    requestIds: ['q'],
    failure: null,
    checks: [{ path: '/n', expect: 'present' }],
    ownPath: null,
    contentHash: 'h',
    mediaUrls: [],
    ...patch,
  });
  async function deliver(targets: LiveTarget[], proofsOpened?: Promise<void>, shown = [A]) {
    const site = await startFakeSite();
    try {
      site.pages.set('/api/revalidate', { status: 200 });
      site.pages.set('/n', { status: 200, html: shown.map((x) => entryMarker(x, 'h')).join('') });
      const release: DeliveredRelease = { tenantId: 't', tenantSlug: 'prufa', releaseId: 'rel', number: 5, bundle: bundle(5, {}), previousBundle: null, requests: [], ...(proofsOpened ? { proofsOpened } : {}) };
      return await confirmSite(db, release, { id: 's', base_url: site.origin, revalidate_url: `${site.origin}/api/revalidate`, webhook_secrets: ['leyndo'] }, targets, { pollMs: 20, timeoutMs: 100 });
    } finally {
      await site.close();
    }
  }

  it('reports each target’s own outcome, after the delivery’s record', async () => {
    const outcome = await deliver([
      target(B),
      target(A),
      target(C, { failure: 'delivery_failed', contentHash: null }),
      target(D, { checks: [], nothingChecked: true }),
    ]);
    expect(outcome).toBe('not_confirmed');
    expect(calls.map((c) => c.fn)).toEqual(['worker_record_delivery', 'worker_record_delivery', 'worker_record_delivery_proofs']);
    expect(calls[1]!.args.p_live_status).toBe('not_confirmed');
    expect(calls[2]!.args.p_results).toEqual([
      { entry_id: A, outcome: 'confirmed', content_hash: 'h', error: null },
      { entry_id: B, outcome: 'missed', content_hash: 'h', error: { code: 'live_not_confirmed', failures: [{ path: '/n', reason: 'marker_missing' }] } },
      { entry_id: C, outcome: 'missed', content_hash: null, error: { code: 'delivery_failed' } },
      { entry_id: D, outcome: 'nothing_checked', content_hash: 'h', error: null },
    ]);
  });

  it('waits for the opening of the proofs only once its own outcome is recorded', async () => {
    let openedNow = () => {};
    const opening = new Promise<void>((resolve) => (openedNow = resolve));
    const done = deliver([target(A)], opening);
    await vi.waitFor(() => expect(argsOf('worker_record_delivery').at(-1)?.p_live_status).toBe('ok'));
    expect(argsOf('worker_record_delivery_proofs')).toEqual([]);
    openedNow();
    expect(await done).toBe('ok');
    expect(argsOf('worker_record_delivery_proofs')).toHaveLength(1);
  });

  it.each([
    ['missing', { code: 'PGRST202', message: 'no function' }],
    ['failing', { code: 'XX000', message: 'broken' }],
  ])('the function %s changes neither the outcome nor a record, and alerts nobody', async (_name, error) => {
    handlers.worker_record_delivery_proofs = () => ({ error });
    expect(await deliver([target(A)])).toBe('ok');
    expect(argsOf('worker_record_delivery').map((a) => [a.p_notify_status, a.p_live_status])).toEqual([['ok', null], [null, 'ok']]);
    expect(mocks.alert).not.toHaveBeenCalled();
  });
});
