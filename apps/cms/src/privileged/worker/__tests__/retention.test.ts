// removeExpiredReleaseFiles with a fake admin client (plan M3-06, spec §7.2): the database claims the
// expired releases and lists their objects, the worker builds the paths through storage-paths,
// removes them per bucket, and marks the releases cleaned, or releases the claim when a removal
// fails. The database side runs in 105_retention.test.sql and retention.integration.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: Array<{ fn: string; args: unknown }> = [];
vi.mock('../alerts', () => ({ alert: async (event: string, args: unknown) => void calls.push({ fn: `alert ${event}`, args }) }));
const { EXPIRY_NAMED, KEEP_TRIES, RELEASES_PER_SWEEP, recordExpiry, removeExpiredReleaseFiles } = await import('../retention');

type Reply = { data?: unknown; error?: { code: string; message: string } };
let replies: Record<string, Reply> = {};
let removeError: Record<string, { message: string } | null> = {};
let objects: Record<string, unknown> = {};
const db = {
  rpc: vi.fn(async (fn: string, args: unknown) => {
    calls.push({ fn, args });
    const reply = replies[fn] ?? {};
    return { data: reply.data ?? null, error: reply.error ?? null };
  }),
  storage: {
    from: (bucket: string) => ({
      download: async (path: string) => {
        calls.push({ fn: 'storage.download', args: path });
        return path in objects ? { data: new Blob([JSON.stringify(objects[path])]), error: null } : { data: null, error: new Error(`no ${path}`) };
      },
      remove: async (names: string[]) => {
        calls.push({ fn: 'storage.remove', args: { bucket, names } });
        return { data: [], error: removeError[bucket] ?? null };
      },
    }),
  },
};

const T = '00000000-0000-4000-8000-00000000a001';
const R1 = '00000000-0000-4000-8000-000000000001';
const R2 = '00000000-0000-4000-8000-000000000002';
const A1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const A2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const now = () => new Date('2026-11-03T13:00:00.000Z');
const bundleRow = (release: string, n: number) => ({ release_id: release, tenant_id: T, tenant_slug: 'prufa', release_number: n, asset_id: null, filename: null });
const mediaRow = (release: string, n: number, asset: string, filename: string) => ({ ...bundleRow(release, n), asset_id: asset, filename });

beforeEach(() => {
  calls.length = 0;
  replies = {};
  removeError = {};
  objects = {};
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('removeExpiredReleaseFiles', () => {
  it('claims at the given clock, removes the bundles and the listed media per bucket, then marks the releases cleaned', async () => {
    replies.worker_claim_release_cleanup_v2 = {
      data: [bundleRow(R1, 1), mediaRow(R1, 1, A1, 'a.jpg'), bundleRow(R2, 2), mediaRow(R2, 2, A2, 'b.png')],
    };

    const result = await removeExpiredReleaseFiles(db as never, { now });

    expect(RELEASES_PER_SWEEP).toBe(20);
    expect(result).toEqual({
      releaseIds: [R1, R2],
      removed: { delivery: ['prufa/releases/1.json', 'prufa/releases/2.json'], mediaPublic: [`prufa/${A1}/a.jpg`, `prufa/${A2}/b.png`] },
    });
    expect(calls).toEqual([
      { fn: 'worker_claim_release_cleanup_v2', args: { p_now: '2026-11-03T13:00:00.000Z', p_limit: 20 } },
      { fn: 'storage.remove', args: { bucket: 'delivery', names: ['prufa/releases/1.json', 'prufa/releases/2.json'] } },
      { fn: 'storage.remove', args: { bucket: 'media-public', names: [`prufa/${A1}/a.jpg`, `prufa/${A2}/b.png`] } },
      { fn: 'worker_finish_release_cleanup', args: { p_release_ids: [R1, R2], p_deleted: true } },
    ]);
  });

  it('does nothing more when nothing has expired', async () => {
    replies.worker_claim_release_cleanup_v2 = { data: [] };

    expect(await removeExpiredReleaseFiles(db as never, { now, limit: 5 })).toEqual({ releaseIds: [], removed: { delivery: [], mediaPublic: [] } });
    expect(calls).toEqual([{ fn: 'worker_claim_release_cleanup_v2', args: { p_now: '2026-11-03T13:00:00.000Z', p_limit: 5 } }]);
  });

  it('skips a media object whose filename the build refuses (it was never copied) and keeps the rest', async () => {
    replies.worker_claim_release_cleanup_v2 = { data: [bundleRow(R1, 1), mediaRow(R1, 1, A1, 'a\\b.jpg'), mediaRow(R1, 1, A2, 'b.png')] };

    const result = await removeExpiredReleaseFiles(db as never, { now });

    expect(result.removed.mediaPublic).toEqual([`prufa/${A2}/b.png`]);
    expect(calls.at(-1)).toEqual({ fn: 'worker_finish_release_cleanup', args: { p_release_ids: [R1], p_deleted: true } });
  });

  it('a failed removal releases the claim and is thrown', async () => {
    replies.worker_claim_release_cleanup_v2 = { data: [bundleRow(R1, 1), mediaRow(R1, 1, A1, 'a.jpg')] };
    removeError['media-public'] = { message: 'storage down' };

    await expect(removeExpiredReleaseFiles(db as never, { now })).rejects.toThrow('media-public remove(1 objects): storage down');
    expect(calls.at(-1)).toEqual({ fn: 'worker_finish_release_cleanup', args: { p_release_ids: [R1], p_deleted: false } });
    expect(calls.some((c) => c.fn === 'worker_finish_release_cleanup' && (c.args as { p_deleted: boolean }).p_deleted)).toBe(false);
  });

  it('a failed claim is thrown and nothing is removed', async () => {
    replies.worker_claim_release_cleanup_v2 = { error: { code: '22023', message: 'p_limit must be between 1 and 100' } };

    await expect(removeExpiredReleaseFiles(db as never, { now, limit: 0 })).rejects.toThrow('worker_claim_release_cleanup_v2: 22023');
    expect(calls.map((c) => c.fn)).toEqual(['worker_claim_release_cleanup_v2']);
  });

  it('a database without the claim that knows expiry is asked today\'s, with a log line', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    replies.worker_claim_release_cleanup_v2 = { error: { code: 'PGRST202', message: 'Could not find the function' } };
    replies.worker_claim_release_cleanup = { data: [bundleRow(R1, 1)] };

    expect((await removeExpiredReleaseFiles(db as never, { now })).releaseIds).toEqual([R1]);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

// Decision 107: a tenant whose switch is on.
describe('retention by expiry', () => {
  const S1 = '5555';
  const expired = { ...bundleRow(R2, 2), unsettled_site_ids: [S1, 's-2'], keep_entries: true };
  const entry = { id: 'e1', revisionId: 'r', contentHash: 'h', slug: 'a', title: 'Titill', sortAt: '2026-01-01', data: { body: 'x' } };

  it('reads each site\'s outage, alerts once per unsettled site naming it, marks, and keeps what checks may ask, then deletes', async () => {
    objects['prufa/releases/2.json'] = { format: 1, tenant: 'prufa', release: 2, entries: { news: [entry] } };
    replies.worker_keep_release_entries = { data: true };
    replies.worker_claim_release_cleanup_v2 = { data: [bundleRow(R1, 1), expired, mediaRow(R2, 2, A2, 'b.png')] };
    replies.worker_sites_last_confirmed = { data: [{ site_id: S1, release_id: R1, release_number: 1 }, { site_id: 's-2', release_id: null, release_number: null }] };

    await removeExpiredReleaseFiles(db as never, { now });

    // Before anything is deleted, in whatever order among themselves; the outages, the alerts, then the mark.
    const deletion = calls.findIndex((c) => c.fn === 'storage.remove');
    const before = calls.slice(1, deletion);
    expect(before).toHaveLength(6);
    expect(before).toEqual(
      expect.arrayContaining([
        { fn: 'worker_sites_last_confirmed', args: { p_site_ids: [S1, 's-2'] } },
        { fn: 'alert release.expired_unsettled', args: { tenantId: T, releaseId: R2, number: 2, siteId: S1, outage: R1 } },
        { fn: 'alert release.expired_unsettled', args: { tenantId: T, releaseId: R2, number: 2, siteId: 's-2', outage: 'never' } },
        { fn: 'worker_mark_expiry_alerted', args: { p_release_id: R2, p_site_ids: [S1, 's-2'] } },
        { fn: 'storage.download', args: 'prufa/releases/2.json' },
        { fn: 'worker_keep_release_entries', args: { p_release_id: R2, p_entries: { news: [{ id: 'e1', slug: 'a', sortAt: '2026-01-01' }] } } },
      ]),
    );
    const fns = calls.map((c) => c.fn);
    expect(fns.indexOf('worker_sites_last_confirmed')).toBeLessThan(fns.indexOf('alert release.expired_unsettled'));
    expect(fns.indexOf('worker_mark_expiry_alerted')).toBeGreaterThan(fns.lastIndexOf('alert release.expired_unsettled'));
    expect(calls.slice(deletion)).toEqual([
      { fn: 'storage.remove', args: { bucket: 'delivery', names: ['prufa/releases/1.json', 'prufa/releases/2.json'] } },
      { fn: 'storage.remove', args: { bucket: 'media-public', names: [`prufa/${A2}/b.png`] } },
      { fn: 'worker_finish_release_cleanup', args: { p_release_ids: [R1, R2], p_deleted: true } },
    ]);
  });

  // The review of #252: a site that confirmed a release newer than the deleted one between the claim and the
  // read isn't in that outage any more; keyed by the newer release, its alert would use up the next outage's email.
  it('a site that confirmed a newer release since the claim is keyed by the release and the site', async () => {
    replies.worker_claim_release_cleanup_v2 = { data: [{ ...expired, keep_entries: false }] };
    replies.worker_sites_last_confirmed = { data: [{ site_id: S1, release_id: 'r-3', release_number: 3 }, { site_id: 's-2', release_id: R1, release_number: 1 }] };

    await removeExpiredReleaseFiles(db as never, { now });

    expect(calls.filter((c) => c.fn === 'alert release.expired_unsettled').map((c) => c.args)).toEqual(
      expect.arrayContaining([
        { tenantId: T, releaseId: R2, number: 2, siteId: S1 },
        { tenantId: T, releaseId: R2, number: 2, siteId: 's-2', outage: R1 },
      ]),
    );
  });

  it.each([
    ['a database without the outages', { code: 'PGRST202', message: 'Could not find the function' }],
    ['outages that could not be read', { code: '57014', message: 'timeout' }],
  ])('%s: the alerts name none (keyed by release and site, as before), and the release is marked', async (_what, error) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    replies.worker_claim_release_cleanup_v2 = { data: [{ ...expired, keep_entries: false }] };
    replies.worker_sites_last_confirmed = { error };

    await removeExpiredReleaseFiles(db as never, { now });

    expect(calls.filter((c) => c.fn.startsWith('alert') || c.fn.startsWith('worker_mark'))).toEqual([
      { fn: 'alert release.expired_unsettled', args: { tenantId: T, releaseId: R2, number: 2, siteId: S1 } },
      { fn: 'alert release.expired_unsettled', args: { tenantId: T, releaseId: R2, number: 2, siteId: 's-2' } },
      { fn: 'worker_mark_expiry_alerted', args: { p_release_id: R2, p_site_ids: [S1, 's-2'] } },
    ]);
  });

  it('a mark that fails does not keep the release public', async () => {
    objects['prufa/releases/2.json'] = { format: 1, tenant: 'prufa', release: 2, entries: {} };
    replies.worker_claim_release_cleanup_v2 = { data: [expired] };
    replies.worker_mark_expiry_alerted = { error: { code: '57014', message: 'timeout' } };
    replies.worker_keep_release_entries = { data: true };

    expect((await removeExpiredReleaseFiles(db as never, { now })).releaseIds).toEqual([R2]);
  });

  const kept = { ...bundleRow(R2, 2), unsettled_site_ids: null, keep_entries: true };
  const tries = () => calls.filter((c) => c.fn === 'storage.download').length;

  it('entries that could not be kept are tried again, and nothing is alerted once they are', async () => {
    replies.worker_claim_release_cleanup_v2 = { data: [kept] };
    replies.worker_keep_release_entries = { data: true };
    setTimeout(() => (objects['prufa/releases/2.json'] = { format: 1, tenant: 'prufa', release: 2, entries: {} }), 5);

    await removeExpiredReleaseFiles(db as never, { now, keepPauseMs: 30 });

    expect(tries()).toBe(2);
    expect(calls.filter((c) => c.fn.startsWith('alert'))).toEqual([]);
  });

  it('and after the last try one alert says why, and the release is deleted all the same', async () => {
    objects['prufa/releases/2.json'] = { format: 1, tenant: 'prufa', release: 2, entries: {} };
    replies.worker_claim_release_cleanup_v2 = { data: [kept] };
    replies.worker_keep_release_entries = { error: { code: '57014', message: 'timeout' } };

    expect((await removeExpiredReleaseFiles(db as never, { now, keepPauseMs: 1 })).releaseIds).toEqual([R2]);

    expect([KEEP_TRIES, tries()]).toEqual([3, 3]);
    expect(calls.filter((c) => c.fn.startsWith('alert'))).toEqual([{ fn: 'alert release.entries_not_kept', args: { tenantId: T, releaseId: R2, number: 2, code: '57014' } }]);
    expect(calls.at(-1)).toEqual({ fn: 'worker_finish_release_cleanup', args: { p_release_ids: [R2], p_deleted: true } });
  });
});

describe('recordExpiry', () => {
  const named = (n: number, over: Record<string, unknown> = {}) => ({
    release_id: `r-${n}`, tenant_id: T, tenant_slug: 'prufa', release_number: n, successor_number: n + 1, reason: 'settled', unsettled_site_ids: [], asset_ids: ['a-1', 'a-2'], today: false, ...over,
  });
  const lines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => c[0] as string);

  it('logs one line of ids, numbers, reasons and counts', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    replies.worker_record_release_expiry = { data: [named(1, { today: true }), named(2, { reason: 'deadline', unsettled_site_ids: ['s-1'], asset_ids: [] })] };

    await recordExpiry(db as never, '2026-11-03T13:00:00.000Z');

    expect(calls).toEqual([{ fn: 'worker_record_release_expiry', args: { p_now: '2026-11-03T13:00:00.000Z' } }]);
    expect(lines(info)).toHaveLength(1);
    const [line] = lines(info) as [string];
    expect(line).toMatch(/^\[cms-worker\] retention: due by expiry \{[^\n]*\}$/);
    expect(JSON.parse(line.slice(line.indexOf('{')))).toEqual({
      releases: 2,
      named: [
        { tenant: 'prufa', release: 1, releaseId: 'r-1', successor: 2, reason: 'settled', media: 2, today: true },
        { tenant: 'prufa', release: 2, releaseId: 'r-2', successor: 3, reason: 'deadline', unsettled: ['s-1'], media: 0, today: false },
      ],
    });
  });

  it('counts every release and names a bounded number; says nothing when there is none', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    replies.worker_record_release_expiry = { data: Array.from({ length: 50 }, (_, i) => named(i)) };
    await recordExpiry(db as never, 'x');
    const line = JSON.parse(lines(info)[0]!.replace(/^[^{]*/, '')) as { releases: number; named: unknown[] };
    expect([line.releases, line.named.length]).toEqual([50, EXPIRY_NAMED]);

    info.mockClear();
    replies.worker_record_release_expiry = { data: [] };
    await recordExpiry(db as never, 'x');
    expect(info).not.toHaveBeenCalled();
  });

  it('never throws', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const code of ['57014', 'PGRST202']) {
      replies.worker_record_release_expiry = { error: { code, message: 'x' } };
      await expect(recordExpiry(db as never, 'x')).resolves.toBeUndefined();
    }
  });
});
