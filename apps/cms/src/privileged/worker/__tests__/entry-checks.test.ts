// The sweep's checks of entries published before a site was connected (entry-checks.ts; spec §7.4),
// with a fake admin client and a fake site: each outcome of the design's table. The database side
// (which entries, the claim, the record's guards, the schedule) is in 119_site_entry_checks and
// entry-checks.integration.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModuleManifest, SiteEntry } from '@litljomi/cms-schema';
import type { Bundle, BundleEntry } from '@litljomi/cms-sdk';
import { entryMarker, html, startFakeSite, type FakeSite } from './fake-site';

const mocks = vi.hoisted(() => ({
  alert: vi.fn(async (_event: string, _details: Record<string, unknown>) => {}),
  module: { current: undefined as unknown },
}));
vi.mock('../alerts', () => ({ alert: (event: string, details: Record<string, unknown>) => mocks.alert(event, details) }));
vi.mock('@/modules/registry', () => ({ getModule: (slug: string) => (slug === 'prufa' ? mocks.module.current : undefined) }));

const { checkEntriesBeforeSite, ENTRY_CHECKS_PER_SWEEP } = await import('../entry-checks');

const TENANT = 't-prufa';
const SITE = 's-1';
const E1 = '11111111-1111-4111-8111-111111111111';
const E2 = '22222222-2222-4222-8222-222222222222';
const E3 = '33333333-3333-4333-8333-333333333333';
const TOKEN = '2026-11-16T12:00:00.000001+00:00';

const module = {
  tenant: 'prufa',
  types: [
    { name: 'news', orderBy: 'date' },
    { name: 'staff', orderBy: 'name' },
    { name: 'settings', orderBy: 'name' },
  ],
  site: {
    news: {
      path: (e: SiteEntry) => `/n/${e.slug}`,
      checks(e: SiteEntry) {
        if (e.slug === 'throws') throw new Error('module bug');
        return [
          { path: `/n/${e.slug}`, expect: 'present' },
          { path: '/n', expect: 'present' },
        ];
      },
    },
    // A7: no page of its own, shown on a shared page.
    staff: { checks: () => [{ path: '/um', expect: 'present' }] },
    // `settings` has no site integration at all: nothing is checked (A7).
  },
} as unknown as ModuleManifest;
mocks.module.current = module;

let site: FakeSite;
let media: string;
const entry = (id: string, slug: string | null, data: Record<string, unknown> = {}): BundleEntry => ({
  id,
  revisionId: 'r-' + id,
  contentHash: 'h-' + id,
  slug,
  title: slug,
  sortAt: null,
  firstPublishedAt: '2026-01-01T00:00:00.000Z',
  lastPublishedAt: '2026-01-01T00:00:00.000Z',
  schemaVersion: 1,
  data,
});

type Claim = {
  tenant_id: string;
  tenant_slug: string;
  site_id: string;
  entry_id: string;
  request_id: string;
  revision_id: string;
  release_id: string;
  release_number: number;
  bundle_path: string;
  previous_bundle_path: string | null;
  attempts: number;
  claimed_at: string;
};
const claim = (entryId: string, patch: Partial<Claim> = {}): Claim => ({
  tenant_id: TENANT,
  tenant_slug: 'prufa',
  site_id: SITE,
  entry_id: entryId,
  request_id: 'q-' + entryId,
  revision_id: 'r-' + entryId,
  release_id: 'rel-5',
  release_number: 5,
  bundle_path: 'prufa/releases/5.json',
  previous_bundle_path: 'prufa/releases/4.json',
  attempts: 0,
  claimed_at: TOKEN,
  ...patch,
});

// The fake admin client: rpc by name, and the delivery bucket by path.
let claims: Claim[] = [];
let objects = new Map<string, unknown>();
let handlers: Record<string, (a: Record<string, unknown>) => { data?: unknown; error?: { code: string; message: string } }> = {};
const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
const db = {
  storage: {
    from: (_bucket: string) => ({
      download: async (path: string) =>
        objects.has(path) ? { data: new Blob([JSON.stringify(objects.get(path))]), error: null } : { data: null, error: new Error(`no ${path}`) },
    }),
  },
  rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    const handler = handlers[fn];
    if (!handler) throw new Error(`unexpected rpc ${fn}`);
    const reply = handler(args);
    return { data: reply.data ?? null, error: reply.error ?? null };
  }),
};
const records = () => calls.filter((c) => c.fn === 'worker_record_entry_check').map((c) => c.args);
const outcomes = () => Object.fromEntries(records().map((a) => [a.p_entry_id as string, a.p_outcome as string]));

const release = (n: number, news: BundleEntry[], extra: Record<string, BundleEntry[]> = {}): Bundle => ({
  format: 1,
  tenant: 'prufa',
  release: n,
  generatedAt: 'x',
  entries: { news, ...extra },
});

const fast = { pollMs: 20, timeoutMs: 300 };

beforeAll(async () => {
  site = await startFakeSite();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', site.origin);
  media = `${site.origin}/storage/v1/object/public/media-public/`;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await site.close();
});

beforeEach(() => {
  calls.length = 0;
  mocks.alert.mockClear();
  site.requests.length = 0;
  site.pages.clear();
  site.handler = null;
  claims = [claim(E1)];
  objects = new Map<string, unknown>([
    ['prufa/current.json', { format: 1, tenant: 'prufa', release: 5, bundle: 'releases/5.json', generatedAt: 'x' }],
    ['prufa/releases/5.json', release(5, [entry(E1, 'a')])],
    ['prufa/releases/4.json', release(4, [])],
  ]);
  handlers = {
    worker_claim_entry_checks: () => ({ data: claims }),
    worker_sites: () => ({ data: [{ id: SITE, base_url: site.origin, revalidate_url: `${site.origin}/r`, webhook_secrets: ['s'] }] }),
    worker_record_entry_check: (a) => ({ data: [{ status: a.p_outcome === 'missed' ? 'pending' : a.p_outcome, attempts: 1, alert: false }] }),
  };
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const page = (...markers: Array<[string, string]>) => ({ status: 200, html: html('', markers.map(([id, hash]) => entryMarker(id, hash)).join('')) });

describe('checkEntriesBeforeSite', () => {
  it('claims at most ENTRY_CHECKS_PER_SWEEP at the options\' clock', async () => {
    claims = [];
    await checkEntriesBeforeSite(db as never, { ...fast, now: () => Date.UTC(2026, 10, 16, 12) });
    expect(ENTRY_CHECKS_PER_SWEEP).toBe(10);
    expect(calls).toEqual([{ fn: 'worker_claim_entry_checks', args: { p_now: '2026-11-16T12:00:00.000Z', p_limit: 10 } }]);
  });

  it('every check passing on the entry\'s own pages is confirmed, with the release and the hash it was proven by', async () => {
    site.pages.set('/n/a', page([E1, 'h-' + E1]));
    site.pages.set('/n', page([E1, 'h-' + E1]));
    await checkEntriesBeforeSite(db as never, fast);
    expect(records()).toEqual([
      expect.objectContaining({ p_site_id: SITE, p_entry_id: E1, p_claimed_at: TOKEN, p_outcome: 'confirmed', p_release_id: 'rel-5', p_content_hash: 'h-' + E1, p_error: null }),
    ]);
    // Nothing was published: the site was never notified, as nothing missed.
    expect(site.requests.filter((r) => r.method === 'POST')).toEqual([]);
  });

  it('an entry with no page of its own is checked on the shared page its module names (A7)', async () => {
    objects.set('prufa/releases/5.json', release(5, [], { staff: [entry(E2, null)] }));
    claims = [claim(E2)];
    site.pages.set('/um', page([E2, 'h-' + E2]));
    await checkEntriesBeforeSite(db as never, fast);
    expect(outcomes()).toEqual({ [E2]: 'confirmed' });
    expect(site.hits('/um')).toBeGreaterThan(0);
  });

  it('a type with nothing to check is nothing_checked once its media answers, never confirmed', async () => {
    objects.set('prufa/releases/5.json', release(5, [], { settings: [entry(E3, null, { logo: `${media}prufa/x/logo.png` })] }));
    claims = [claim(E3)];
    site.pages.set('/storage/v1/object/public/media-public/prufa/x/logo.png', { status: 200 });
    await checkEntriesBeforeSite(db as never, fast);
    expect(outcomes()).toEqual({ [E3]: 'nothing_checked' });
  });

  it.each([
    ['answers 500', () => ({ status: 500, html: '' })],
    ['shows an older hash', () => page([E1, 'old'])],
    ['shows no marker', () => page()],
  ])('a site that %s is a miss, with the failures, after one resend of the latest release', async (_name, answer) => {
    site.handler = (req) => (req.method === 'POST' ? { status: 200, html: '{}' } : answer());
    await checkEntriesBeforeSite(db as never, fast);
    const [r] = records();
    expect(r).toMatchObject({ p_outcome: 'missed', p_release_id: 'rel-5', p_error: { code: 'live_not_confirmed' } });
    expect((r!.p_error as { failures: unknown[] }).failures.length).toBeGreaterThan(0);
    const posts = site.requests.filter((q) => q.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0]!.body.toString('utf8'))).toEqual({ tenant: 'prufa', release: 5 });
  });

  it('a site that times out is a miss', async () => {
    site.handler = (req) => (req.method === 'POST' ? { status: 200, html: '{}' } : 'hang');
    await checkEntriesBeforeSite(db as never, fast);
    expect(outcomes()).toEqual({ [E1]: 'missed' });
  });

  it('the pointer naming another release (it moved during the check) releases the claims and checks nothing', async () => {
    objects.set('prufa/current.json', { format: 1, tenant: 'prufa', release: 6, bundle: 'releases/6.json', generatedAt: 'x' });
    claims = [claim(E1), claim(E2)];
    await checkEntriesBeforeSite(db as never, fast);
    expect(records()).toEqual([
      expect.objectContaining({ p_entry_id: E1, p_outcome: 'released', p_claimed_at: TOKEN }),
      expect.objectContaining({ p_entry_id: E2, p_outcome: 'released', p_claimed_at: TOKEN }),
    ]);
    expect(site.requests).toEqual([]);
  });

  it('an entry whose published revision is not in the release the site serves is a miss, not_in_release, with no fetch', async () => {
    objects.set('prufa/releases/5.json', release(5, [{ ...entry(E1, 'a'), revisionId: 'r-other' }]));
    claims = [claim(E1), claim(E2)];
    await checkEntriesBeforeSite(db as never, fast);
    expect(records()).toEqual([
      expect.objectContaining({ p_entry_id: E1, p_outcome: 'missed', p_error: { code: 'not_in_release' } }),
      expect.objectContaining({ p_entry_id: E2, p_outcome: 'missed', p_error: { code: 'not_in_release' } }),
    ]);
    expect(site.requests).toEqual([]);
  });

  it('a module whose checks throw is a miss, checks_failed, with no fetch', async () => {
    objects.set('prufa/releases/5.json', release(5, [entry(E1, 'throws')]));
    await checkEntriesBeforeSite(db as never, fast);
    expect(records()).toEqual([expect.objectContaining({ p_outcome: 'missed', p_error: { code: 'checks_failed' } })]);
    expect(site.requests).toEqual([]);
  });

  it('a site no longer active releases its claims', async () => {
    handlers.worker_sites = () => ({ data: [] });
    await checkEntriesBeforeSite(db as never, fast);
    expect(outcomes()).toEqual({ [E1]: 'released' });
    expect(site.requests).toEqual([]);
  });

  it('a pointer that cannot be read releases the claims and throws, so the sweep reports the step', async () => {
    objects.delete('prufa/current.json');
    await expect(checkEntriesBeforeSite(db as never, fast)).rejects.toThrow();
    expect(outcomes()).toEqual({ [E1]: 'released' });
  });

  it('the checks that end unconfirmed alert the platform admin once per site, when the database says so', async () => {
    claims = [claim(E1), claim(E2, { revision_id: 'gone' })];
    objects.set('prufa/releases/5.json', release(5, [entry(E1, 'a'), entry(E2, 'b')]));
    handlers.worker_record_entry_check = (a) => ({ data: [{ status: 'unconfirmed', attempts: 10, alert: a.p_entry_id === E1 }] });
    site.handler = (req) => (req.method === 'POST' ? { status: 200, html: '{}' } : { status: 500, html: '' });
    await checkEntriesBeforeSite(db as never, fast);
    expect(mocks.alert.mock.calls).toEqual([
      ['delivery.entry_checks_unconfirmed', { tenantId: TENANT, siteId: SITE, entryId: E1, attempts: 10 }],
    ]);
  });

  it('a record that fails is logged and the others are still recorded', async () => {
    claims = [claim(E1), claim(E2)];
    objects.set('prufa/releases/5.json', release(5, [entry(E1, 'a')]));
    handlers.worker_record_entry_check = (a) => (a.p_entry_id === E1 ? { error: { code: '57014', message: 'timeout' } } : { data: [] });
    site.handler = () => ({ status: 500, html: '' });
    await checkEntriesBeforeSite(db as never, fast);
    expect(records().map((a) => a.p_entry_id).sort()).toEqual([E1, E2]);
    expect(console.error).toHaveBeenCalled();
  });

  it('a database without the functions (the app deployed before the migration) skips the step', async () => {
    handlers.worker_claim_entry_checks = () => ({ error: { code: 'PGRST202', message: 'Could not find the function' } });
    await expect(checkEntriesBeforeSite(db as never, fast)).resolves.toBeUndefined();
    expect(calls.map((c) => c.fn)).toEqual(['worker_claim_entry_checks']);
    expect(console.warn).toHaveBeenCalled();
  });

  it('is skipped when the run has no time left for a check window and its margin', async () => {
    await checkEntriesBeforeSite(db as never, { ...fast, runDeadline: Date.now() + fast.timeoutMs + 29_000 });
    expect(calls).toEqual([]);
  });

  it('with nothing claimed, reads nothing and writes nothing', async () => {
    claims = [];
    await checkEntriesBeforeSite(db as never, fast);
    expect(calls.map((c) => c.fn)).toEqual(['worker_claim_entry_checks']);
    expect(site.requests).toEqual([]);
  });
});
