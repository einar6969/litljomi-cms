// Unit tests of the release build (plan Task 20, decisions 34 and 35; spec §5.6, §7.1, §7.2) with a
// fake admin client and an in-memory storage stub: the two-pass omission, the failure path at each
// step, the storage calls' exact options, and https media URLs (decision 34.3: real URLs are
// https; the local stack's are http, so the integration tests prove media at the storage level).
// The database's side runs against the local stack in build-release.integration.test.ts.
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import sharp from 'sharp';
import { z } from 'zod';
import {
  ProjectionError,
  defineModule,
  defineType,
  entryContentHash,
  image,
  link,
  resolveEntry,
  text,
  type FieldKind,
} from '@litljomi/cms-schema';
import type { Bundle, Pointer } from '@litljomi/cms-sdk';
import { publicImage } from '../../../lib/public-image';

type Call = { fn: string; args: Record<string, unknown> };
type Reply = { data?: unknown; error?: { code: string; message: string } };

const calls: Call[] = [];
let handlers: Record<string, (args: Record<string, unknown>) => Reply> = {};
const fakeClient = {
  rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    const handler = handlers[fn];
    if (!handler) throw new Error(`unexpected rpc ${fn}`);
    const reply = handler(args);
    return { data: reply.data ?? null, error: reply.error ?? null };
  }),
};
vi.mock('../../admin-client', () => ({ createAdminClient: () => fakeClient }));
const alertMock = vi.fn(async (_event: string, _details: Record<string, unknown>) => {});
vi.mock('../alerts', () => ({ alert: (event: string, details: Record<string, unknown>) => alertMock(event, details) }));

const article = defineType({
  name: 'article',
  version: 2,
  label: 'Grein',
  fields: {
    title: text({ label: 'Titill', required: true }),
    pic: image({ label: 'Mynd' }),
    related: link({ label: 'Tengt' }),
  },
  preview: { title: 'title' },
  orderBy: 'title',
  // Version 1 called the title `heading` (M2-05). A heading of 'boom' makes the transform throw.
  transforms: {
    1: (d) => {
      const { heading, ...rest } = d as Record<string, unknown>;
      if (heading === 'boom') throw new Error('transform failed');
      return { ...rest, title: heading };
    },
  },
});
// A field whose projection fails when its target entry does not resolve, so an omission cascades.
const targetSchema = z.strictObject({ _ref: z.string(), _kind: z.literal('entry') });
const requiredTarget: FieldKind<{ _ref: string; _kind: 'entry' }, unknown> = {
  kind: 'link',
  label: 'Markmið',
  required: true,
  draftSchema: () => targetSchema,
  publishSchema: () => targetSchema,
  project: (v, ctx) => {
    if (v == null) return null;
    const e = resolveEntry(ctx, v._ref);
    if (e === null) throw new ProjectionError('pair', [{ code: 'custom', path: ['target'], message: 'target missing', input: v }]);
    return e;
  },
  tsType: () => 'unknown',
  withOptions: () => requiredTarget,
};
const pair = defineType({
  name: 'pair',
  version: 1,
  label: 'Par',
  fields: { target: requiredTarget },
  preview: { title: 'target' },
  orderBy: 'target',
});
// A type with no site integration: nothing on the site is checked for it (A7).
const blurb = defineType({
  name: 'blurb',
  version: 1,
  label: 'Klausa',
  fields: { title: text({ label: 'Titill', required: true }) },
  preview: { title: 'title' },
  orderBy: 'title',
});
// A12: a type whose entries editors put in order (spec §5.1).
const card = defineType({
  name: 'card',
  version: 1,
  label: 'Spjald',
  fields: { title: text({ label: 'Titill' }) },
  preview: { title: 'title' },
  orderBy: 'manual',
});
const testModule = defineModule({
  tenant: 'prufa',
  locale: 'is',
  branding: { name: 'Prufa' },
  types: [article, pair, blurb, card],
  structure: [],
  site: {
    article: {
      path: (e) => `/greinar/${e.slug}`,
      checks: (e, release) => [{ path: `/greinar/${e.slug}`, expect: release.entries('article').some((x) => x.id === e.id) ? 'present' : 'absent' }],
    },
  },
});
vi.mock('@/modules/registry', () => ({
  getModule: (slug: string) => (slug === 'prufa' ? testModule : undefined),
  getType: (slug: string, type: string) => (slug === 'prufa' ? testModule.types.find((t) => t.name === type) : undefined),
}));

const {
  buildRelease,
  BUNDLE_CACHE_CONTROL,
  MAX_STORED_OMISSION_DETAILS,
  POINTER_CACHE_CONTROL,
  POINTER_DEADLINE_MS,
  RECORD_MEDIA_ATTEMPTS,
  RECORD_MEDIA_WAIT_MS,
  supabaseReleaseStorage,
} = await import('../build-release');
type ReleaseStorage = import('../build-release').ReleaseStorage;

const TENANT = '00000000-0000-4000-8000-00000000a009';
const RELEASE = '00000000-0000-4000-8000-0000000000c1';
const E1 = '11111111-1111-4111-8111-111111111111';
const E2 = '22222222-2222-4222-8222-222222222222';
const E3 = '33333333-3333-4333-8333-333333333333';
const A1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const A2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const STAMP = '2026-11-02T09:00:00.000Z';
const mediaUrl = (p: string) => `https://media.test/${p}`;
const now = () => new Date(STAMP);

type SnapEntry = {
  entry_id: string;
  type: string;
  slug: string | null;
  revision_id: string;
  schema_version: number;
  data: unknown;
  title: string | null;
  sort_at: string | null;
  first_published_at: string;
  last_published_at: string;
  /** A12: the entry's place among the snapshot's entries of its type (absent from a database before A12). */
  order_rank?: number;
  refs: Array<{ path: string; kind: 'entry' | 'asset'; id: string }>;
};
const entry = (id: string, data: Record<string, unknown>, o: Partial<SnapEntry> = {}): SnapEntry => ({
  entry_id: id,
  type: 'article',
  slug: `s-${id.slice(0, 4)}`,
  revision_id: id.replace(/^./, 'f'),
  schema_version: 2,
  data,
  title: String(data.title ?? ''),
  sort_at: null,
  first_published_at: '2026-11-01T10:00:00+00:00',
  last_published_at: '2026-11-02T10:00:00.123456+00:00',
  refs: [],
  ...o,
});
const asset = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  original_path: `${TENANT}/${id}/a.jpg`,
  filename: 'a.jpg',
  mime: 'image/jpeg',
  width: 800,
  height: 600,
  focal_x: null,
  focal_y: null,
  default_alt: 'alt',
  public_path: null,
  archived: false,
  caption: null,
  credit: null,
  ...o,
});
const picRef = (id: string) => ({ path: '$."pic"', kind: 'asset' as const, id });
const relRef = (id: string) => ({ path: '$."related"."entry"', kind: 'entry' as const, id });

let snapshot: { entries: SnapEntry[]; assets: ReturnType<typeof asset>[]; requests: Array<{ id: string; entry_id: string; action: string; revision_id: string | null }> };
let previous: Record<string, unknown>;

/** An in-memory storage stub; `fail` makes one operation throw. */
/** An original with metadata, and the two lines a build logs when it publishes one (S35). */
const ORIGINAL = new Uint8Array(await sharp({ create: { width: 8, height: 6, channels: 3, background: '#c87828' } }).withExif({ IFD0: { Artist: 'leyndarmál' } }).jpeg().toBuffer());
const published = (id: string) => [`download media-private/${TENANT}/${id}/a.jpg`, `upload media-public/prufa/${id}/a.jpg`];
const mediaOps = () => mem.ops.filter((o) => o.includes('media-p'));

function memoryStorage() {
  const objects = new Map<string, { body: Uint8Array; cacheControl?: string; contentType?: string; metadata?: Record<string, unknown> }>();
  const ops: string[] = [];
  const fail: { upload?: (path: string) => boolean; download?: (path: string) => boolean } = {};
  const tamper: { download?: (path: string, body: Uint8Array) => Uint8Array } = {};
  const storage: ReleaseStorage = {
    async upload(bucket, path, body, o) {
      ops.push(`upload ${bucket}/${path}`);
      if (fail.upload?.(path)) throw new Error(`upload failed: ${path}`);
      const key = `${bucket}/${path}`;
      if (!o.upsert && objects.has(key)) throw new Error('exists');
      objects.set(key, { body, cacheControl: o.cacheControl, contentType: o.contentType, ...(o.metadata ? { metadata: o.metadata } : {}) });
    },
    async download(bucket, path) {
      ops.push(`download ${bucket}/${path}`);
      if (fail.download?.(path)) throw new Error(`download failed: ${path}`);
      const o = objects.get(`${bucket}/${path}`);
      if (!o) throw new Error(`not found: ${bucket}/${path}`);
      return tamper.download ? tamper.download(path, o.body) : o.body;
    },
  };
  const put = (key: string, value: unknown) => objects.set(key, { body: new TextEncoder().encode(JSON.stringify(value)) });
  const json = <T>(key: string): T => JSON.parse(new TextDecoder().decode(objects.get(key)!.body)) as T;
  return { storage, objects, ops, fail, tamper, put, json };
}

let mem: ReturnType<typeof memoryStorage>;
/** The worker's clock (ms): begin_release succeeds at 0; `clockAt` is what it reads after that. */
let clockAt: number;
let clockReads: number;
const clock = () => (clockReads++ === 0 ? 0 : clockAt);
const build = () => buildRelease(TENANT, { storage: mem.storage, mediaUrl, now, clock });
const finishCalls = () => calls.filter((c) => c.fn === 'worker_finish_release').map((c) => c.args);

beforeEach(() => {
  calls.length = 0;
  alertMock.mockClear();
  clockAt = 1_000;
  clockReads = 0;
  mem = memoryStorage();
  mem.objects.set(`media-private/${TENANT}/${A1}/a.jpg`, { body: ORIGINAL });
  mem.objects.set(`media-private/${TENANT}/${A2}/a.jpg`, { body: ORIGINAL });
  snapshot = {
    entries: [
      entry(E1, { title: 'Eitt', pic: { _ref: A1, _kind: 'asset', alt: 'mynd' }, related: { entry: { _ref: E2, _kind: 'entry' } } }, {
        refs: [picRef(A1), relRef(E2)],
        sort_at: '2026-10-15T00:00:00+00:00',
      }),
      entry(E2, { title: 'Tvö' }),
    ],
    assets: [asset(A1)],
    requests: [
      { id: 'r1', entry_id: E1, action: 'publish', revision_id: 'x' },
      { id: 'r2', entry_id: E2, action: 'publish', revision_id: 'y' },
      { id: 'r3', entry_id: E3, action: 'unpublish', revision_id: null },
    ],
  };
  previous = { id: null, number: null, bundle_path: null };
  handlers = {
    worker_begin_release: () => ({ data: { id: RELEASE, tenant_id: TENANT, number: 3, status: 'building' } }),
    worker_previous_release: () => ({ data: previous }),
    worker_release_snapshot_v2: () => ({
      data: { release: { id: RELEASE, tenant_id: TENANT, number: 3, status: 'building' }, tenant: { id: TENANT, slug: 'prufa' }, ...snapshot },
    }),
    worker_pointer_check: () => ({ data: [{ building: true, latest_delivered: null }] }),
    worker_finish_release: () => ({ data: null }),
    // M3-06: the media is recorded before copying; copy what has no public path, nothing is being deleted.
    worker_record_release_media: (args) => ({
      data: [...(args.p_asset_ids as string[])].sort().map((id) => ({
        asset_id: id,
        copy: snapshot.assets.find((x) => x.id === id)?.public_path == null,
        deleting: false,
      })),
    }),
    // M3-02: after a failure, the tenant's next build is scheduled (retries left).
    worker_release_retry: () => ({ data: [{ status: 'failed', next_attempt_at: '2026-11-03T12:01:00Z', retries_exhausted: false }] }),
    // Decision 107: what the release changed is recorded before the pointer; what it read is settled after it.
    worker_record_release_changes: (args) => ({ data: (args.p_changes as unknown[]).length }),
    worker_settle_release_inputs: () => ({ data: null }),
  };
});

const OLD_POINTER: Pointer = { format: 1, tenant: 'prufa', release: 2, bundle: 'releases/2.json', generatedAt: STAMP };
/** A delivered release 2 whose bundle and pointer are in storage. */
const withPreviousRelease = () => {
  mem.put('delivery/prufa/releases/2.json', { format: 1, tenant: 'prufa', release: 2, generatedAt: STAMP, entries: {} });
  mem.put('delivery/prufa/current.json', OLD_POINTER);
  previous = { id: 'prev', number: 2, bundle_path: 'prufa/releases/2.json', status: 'delivered' };
};

describe('buildRelease: delivery', () => {
  // Phase 0 instrumentation (docs-1.0:docs/plans/2026-12-03-publish-latency.md): measurement only.
  it('logs each step’s duration, and says the pointer carries its metadata (Phase 1b)', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    onTestFinished(() => info.mockRestore());
    let t = 0;
    const result = await buildRelease(TENANT, { storage: mem.storage, mediaUrl, now, clock: () => (t += 7) });

    expect(result.pointerMetadata).toBe(true);
    const lines = info.mock.calls.filter(([m]) => m === '[cms-worker] build').map(([, d]) => d as { steps: Record<string, number> });
    expect(lines).toEqual([{ tenant: 'prufa', release: 3, status: 'delivered', totalMs: expect.any(Number), steps: expect.any(Object) }]);
    // Each step is timed by its own two clock reads (7 ms apart here).
    expect(Object.keys(lines[0]!.steps)).toEqual(
      expect.arrayContaining(['previous_release', 'snapshot', 'project', 'copy_media', 'bundle_upload', 'bundle_verify', 'record_changes', 'pointer_upload', 'pointer_verify', 'finish', 'settle_inputs']),
    );
    for (const ms of Object.values(lines[0]!.steps)) expect(ms).toBeGreaterThanOrEqual(7);
  });

  // Phase 1a: the pointer's fields are its user metadata, written in the same upload.
  it('writes the pointer with its own fields as user metadata, and the bundle with none', async () => {
    await build();
    const pointerObject = mem.objects.get('delivery/prufa/current.json')!;
    expect(pointerObject.metadata).toEqual(mem.json<Pointer>('delivery/prufa/current.json'));
    expect(pointerObject.metadata).toEqual({ format: 1, tenant: 'prufa', release: 3, bundle: 'releases/3.json', generatedAt: STAMP });
    expect(mem.objects.get('delivery/prufa/releases/3.json')!.metadata).toBeUndefined();
  });

  it('logs the failed step and the time spent when a build fails, with no pointer metadata claimed', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    onTestFinished(() => info.mockRestore());
    mem.tamper.download = (p, body) => (p.endsWith('3.json') ? new Uint8Array([...body, 32]) : body);

    const result = await build();

    expect(result.status).toBe('failed');
    expect(result.pointerMetadata).toBeUndefined();
    const lines = info.mock.calls.filter(([m]) => m === '[cms-worker] build').map(([, d]) => d);
    expect(lines).toEqual([{ tenantId: TENANT, release: 3, status: 'failed', step: 'bundle_verify', totalMs: expect.any(Number), steps: expect.objectContaining({ bundle_verify: expect.any(Number) }) }]);
  });

  it('writes the bundle, reads it back, writes the pointer, reads it back, then finishes delivered', async () => {
    const result = await build();

    expect(result.status).toBe('delivered');
    expect(result).toMatchObject({ releaseId: RELEASE, number: 3, omitted: [], previousBundle: null });
    // When the pointer was written, for the live check's resend (decision 48).
    expect(result.pointerWrittenAt).toBe(Date.parse(STAMP));
    // Every linked request is returned for the live checks (Task 21).
    expect(result.requests).toEqual([
      { id: 'r1', entryId: E1, action: 'publish' },
      { id: 'r2', entryId: E2, action: 'publish' },
      { id: 'r3', entryId: E3, action: 'unpublish' },
    ]);
    expect(mem.ops).toEqual([
      ...published(A1),
      'upload delivery/prufa/releases/3.json',
      'download delivery/prufa/releases/3.json',
      // The current pointer is read before it is replaced (decision 37.1 (c)); none yet here.
      'download delivery/prufa/current.json',
      'upload delivery/prufa/current.json',
      'download delivery/prufa/current.json',
    ]);
    // S35: what is public is the picture without its metadata, never the original's own bytes.
    const media = mem.objects.get(`media-public/prufa/${A1}/a.jpg`)!;
    expect(media.body).toEqual(publicImage(ORIGINAL));
    expect([ORIGINAL, media.body].map((b) => Buffer.from(b).includes('leyndarm'))).toEqual([true, false]);
    expect([media.cacheControl, media.contentType]).toEqual(['max-age=3600', 'image/jpeg']);
    expect(mem.objects.get(`media-private/${TENANT}/${A1}/a.jpg`)!.body).toBe(ORIGINAL);
    const bundleObject = mem.objects.get('delivery/prufa/releases/3.json')!;
    expect(bundleObject.cacheControl).toBe(BUNDLE_CACHE_CONTROL);
    expect(bundleObject.contentType).toBe('application/json');
    expect(mem.objects.get('delivery/prufa/current.json')!.cacheControl).toBe(POINTER_CACHE_CONTROL);
    expect(mem.json<Pointer>('delivery/prufa/current.json')).toEqual({
      format: 1,
      tenant: 'prufa',
      release: 3,
      bundle: 'releases/3.json',
      generatedAt: STAMP,
    });
    expect(mem.json<Bundle>('delivery/prufa/releases/3.json')).toEqual(result.bundle);
    expect(finishCalls()).toEqual([
      {
        p_release_id: RELEASE,
        p_status: 'delivered',
        p_bundle_path: 'prufa/releases/3.json',
        p_error: null,
        p_request_ids: ['r1', 'r2', 'r3'],
        p_public_assets: [{ id: A1, public_path: `prufa/${A1}/a.jpg` }],
      },
    ]);
    expect(calls.map((c) => c.fn)).toEqual([
      'worker_begin_release',
      'worker_previous_release',
      'worker_release_snapshot_v2',
      'worker_record_release_media',
      'worker_pointer_check',
      'worker_record_release_changes',
      'worker_finish_release',
      'worker_settle_release_inputs',
    ]);
    expect(calls.find((c) => c.fn === 'worker_pointer_check')!.args).toEqual({ p_release_id: RELEASE });
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('builds each entry as §7.2 describes, with contentHash over the record minus contentHash', async () => {
    const { bundle } = await build();

    expect(bundle).toMatchObject({ format: 1, tenant: 'prufa', release: 3, generatedAt: STAMP });
    expect(Object.keys(bundle!.entries)).toEqual(['article']);
    const [one, two] = bundle!.entries['article']!;
    expect(one).toEqual({
      id: E1,
      revisionId: snapshot.entries[0]!.revision_id,
      contentHash: entryContentHash(one as unknown as Record<string, unknown>),
      slug: snapshot.entries[0]!.slug,
      title: 'Eitt',
      sortAt: '2026-10-15T00:00:00.000Z',
      firstPublishedAt: '2026-11-01T10:00:00.000Z',
      lastPublishedAt: '2026-11-02T10:00:00.123Z',
      schemaVersion: 2,
      data: {
        title: 'Eitt',
        pic: {
          id: A1,
          url: `https://media.test/prufa/${A1}/a.jpg`,
          width: 800,
          height: 600,
          mime: 'image/jpeg',
          alt: 'mynd',
          focal: null,
          caption: null,
          credit: null,
        },
        related: { entry: { id: E2, type: 'article', slug: two!.slug, title: 'Tvö', path: `/greinar/${two!.slug}` } },
      },
    });
    expect(Object.keys(one!)).toEqual([
      'id', 'revisionId', 'contentHash', 'slug', 'title', 'sortAt', 'firstPublishedAt', 'lastPublishedAt', 'schemaVersion', 'data',
    ]);
    expect(two!.data).toEqual({ title: 'Tvö', pic: null, related: null });
    expect(one!.contentHash).not.toBe(two!.contentHash);
  });

  // Media library L3: the file's caption and credit come from the snapshot's asset row and are
  // delivered with the image (plan section 3.3); the alt text is the use's own.
  it("delivers the file's caption and credit with the image, inside the entry's hash", async () => {
    snapshot.assets = [asset(A1, { caption: 'Kanilsnúðar á bakka', credit: 'Anna Önnudóttir' })];
    const first = (await build()).bundle!.entries['article']![0]!;
    expect(first.data['pic']).toEqual({
      id: A1,
      url: `https://media.test/prufa/${A1}/a.jpg`,
      width: 800,
      height: 600,
      mime: 'image/jpeg',
      alt: 'mynd',
      focal: null,
      caption: 'Kanilsnúðar á bakka',
      credit: 'Anna Önnudóttir',
    });
    // The hash covers the whole record (§7.2), so it covers the caption and credit too.
    expect(first.contentHash).toBe(entryContentHash(first as unknown as Record<string, unknown>));
  });

  it('reads the previous release right after beginning and returns its bundle', async () => {
    const old: Bundle = { format: 1, tenant: 'prufa', release: 2, generatedAt: STAMP, entries: {} };
    withPreviousRelease();

    const result = await build();

    expect(result.status).toBe('delivered');
    expect(result.previousBundle).toEqual(old);
    expect(mem.ops[0]).toBe('download delivery/prufa/releases/2.json');
    expect(mem.json<Pointer>('delivery/prufa/current.json').release).toBe(3);
    expect(calls.map((c) => c.fn).slice(0, 3)).toEqual(['worker_begin_release', 'worker_previous_release', 'worker_release_snapshot_v2']);
  });

  it('writes over an object an earlier build left there, so nothing from before S35 stays', async () => {
    mem.objects.set(`media-public/prufa/${A1}/a.jpg`, { body: ORIGINAL });

    const result = await build();

    expect(result.status).toBe('delivered');
    expect(finishCalls()[0]!.p_public_assets).toEqual([{ id: A1, public_path: `prufa/${A1}/a.jpg` }]);
    expect(mem.objects.get(`media-public/prufa/${A1}/a.jpg`)!.body).toEqual(publicImage(ORIGINAL));
  });

  it('does not copy an asset that is already public, and resolves it from its public path', async () => {
    snapshot.assets = [asset(A1, { public_path: `prufa/${A1}/a.jpg` })];

    const result = await build();

    expect(mediaOps()).toEqual([]);
    expect(finishCalls()[0]!.p_public_assets).toEqual([]);
    expect((result.bundle!.entries['article']![0]!.data as { pic: { url: string } }).pic.url).toBe(`https://media.test/prufa/${A1}/a.jpg`);
  });

  // Enhancement A4: the project's own URL decides; only a loopback http one (a local stack) delivers http media.
  it.each([
    ['a local stack', 'http://127.0.0.1:54331', `http://127.0.0.1:54331/storage/v1/object/public/media-public/prufa/${A1}/a.jpg`],
    ['a hosted project', 'https://abcdefghijklmnopqrst.supabase.co', `https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/media-public/prufa/${A1}/a.jpg`],
    ['an http address that is not loopback', 'http://abcdefghijklmnopqrst.supabase.co', null],
  ])('with the project URL of %s, an image resolves to %s', async (_name, projectUrl, expected) => {
    snapshot.assets = [asset(A1, { public_path: `prufa/${A1}/a.jpg` })];
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', projectUrl);
    try {
      const result = await buildRelease(TENANT, { storage: mem.storage, now, clock });
      expect(result.status).toBe('delivered');
      const pic = (result.bundle!.entries['article']![0]!.data as { pic: { url: string } | null }).pic;
      expect(pic === null ? null : pic.url).toBe(expected);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('an archived asset is neither copied nor resolved', async () => {
    snapshot.assets = [asset(A1, { archived: true })];

    const result = await build();

    expect(result.status).toBe('delivered');
    expect(mediaOps()).toEqual([]);
    expect((result.bundle!.entries['article']![0]!.data as { pic: unknown }).pic).toBeNull();
  });

  it('a tenant with no published entries gets an empty bundle', async () => {
    snapshot = { entries: [], assets: [], requests: [] };

    const result = await build();

    expect(result.status).toBe('delivered');
    expect(result.bundle!.entries).toEqual({});
    expect(finishCalls()[0]!.p_request_ids).toEqual([]);
  });
});

// A7, §7.4: an entry whose type has no integration, or whose checks are empty, can be delivered but
// never proven live; the release records it so the editor sees "published, not confirmed".
describe('buildRelease: entries with nothing to check (A7)', () => {
  it('records the linked entries with no page check as nothing checked, beside the release’s other entry errors', async () => {
    snapshot.entries.push(entry(E3, { title: 'Þrjú' }, { type: 'blurb', slug: null, schema_version: 1 }));
    snapshot.requests = [
      { id: 'r1', entry_id: E1, action: 'publish', revision_id: 'x' },
      { id: 'r3', entry_id: E3, action: 'publish', revision_id: 'z' },
    ];
    const result = await build();
    expect(result.status).toBe('delivered');
    expect(finishCalls()[0]!.p_error).toEqual({ nothingChecked: [{ entryId: E3 }] });
    expect(alertMock).not.toHaveBeenCalled();
  });

  it('records nothing when every linked entry has a page check', async () => {
    await build();
    expect(finishCalls()[0]!.p_error).toBeNull();
  });
});

describe('buildRelease: entries left out (fail closed, §7.1)', () => {
  it('omits an entry that fails projection; other entries resolve it to null; records and alerts', async () => {
    // E2's stored revision no longer validates (title is required); E1 references E2 and A1; E2 references A2.
    snapshot.entries[1] = entry(E2, { pic: { _ref: A2, _kind: 'asset', alt: '' } }, { refs: [picRef(A2)] });
    snapshot.assets = [asset(A1), asset(A2)];

    const result = await build();

    expect(result.status).toBe('delivered');
    const ids = result.bundle!.entries['article']!.map((e) => e.id);
    expect(ids).toEqual([E1]);
    expect((result.bundle!.entries['article']![0]!.data as { related: unknown }).related).toEqual({ entry: null });
    expect(result.omitted).toEqual([
      { entryId: E2, requestIds: ['r2'], error: { code: 'projection_failed', issues: [expect.objectContaining({ path: ['title'] })] } },
    ]);
    // Only assets of included entries are copied.
    expect(mediaOps()).toEqual([
      ...published(A1),
    ]);
    const finish = finishCalls()[0]!;
    expect(finish.p_status).toBe('delivered');
    expect(finish.p_error).toEqual({ omitted: result.omitted });
    expect(finish.p_request_ids).toEqual(['r1', 'r2', 'r3']);
    expect(finish.p_public_assets).toEqual([{ id: A1, public_path: `prufa/${A1}/a.jpg` }]);
    expect(alertMock).toHaveBeenCalledTimes(1);
    expect(alertMock).toHaveBeenCalledWith('release.entry_omitted', {
      tenantId: TENANT,
      releaseId: RELEASE,
      number: 3,
      omitted: result.omitted,
    });
  });

  it('repeats until no included entry refers to one left out (an omission can cascade)', async () => {
    // E2 fails validation; E3 (a pair) needs E2, so it fails once E2 is left out; E1 links to E3.
    snapshot.entries[0]!.data = { title: 'Eitt', related: { entry: { _ref: E3, _kind: 'entry' } } };
    snapshot.entries[0]!.refs = [relRef(E3)];
    snapshot.entries[1] = entry(E2, {});
    snapshot.entries.push(entry(E3, { target: { _ref: E2, _kind: 'entry' } }, { type: 'pair', schema_version: 1, title: null, refs: [relRef(E2)] }));

    const result = await build();

    expect(result.omitted.map((o) => o.entryId)).toEqual([E2, E3]);
    expect(result.omitted[1]!.error).toMatchObject({ code: 'projection_failed', issues: [expect.objectContaining({ path: ['target'] })] });
    expect(Object.values(result.bundle!.entries).flat().map((e) => e.id)).toEqual([E1]);
    expect((result.bundle!.entries['article']![0]!.data as { related: unknown }).related).toEqual({ entry: null });
  });

  it('upcasts a revision at an older schema version in memory and delivers it at the current version (M2-05)', async () => {
    const stored = { heading: 'Tvö', legacy: 'ignored' };
    snapshot.entries[1] = entry(E2, stored, { schema_version: 1, title: 'Tvö' });
    const before = structuredClone(stored);

    const result = await build();

    expect(result.status).toBe('delivered');
    expect(result.omitted).toEqual([]);
    const e2 = result.bundle!.entries['article']!.find((e) => e.id === E2)!;
    expect(e2.schemaVersion).toBe(2);
    expect(e2.data).toEqual({ title: 'Tvö', pic: null, related: null });
    expect(e2.contentHash).toBe(entryContentHash({ ...e2 }));
    // The revision is read, never rewritten: the snapshot's data is unchanged (the build writes no revision).
    expect(snapshot.entries[1]!.data).toEqual(before);
    // E1 still links to E2, which resolves.
    expect((result.bundle!.entries['article']![0]!.data as { related: { entry: { id: string } } }).related.entry.id).toBe(E2);
  });

  it('omits an entry whose revision cannot be upcast (newer than the type, or a failing transform), or of an unknown type', async () => {
    snapshot.entries[1] = entry(E2, { title: 'Tvö' }, { schema_version: 3 });
    snapshot.entries.push(entry(E3, { title: 'Þrjú' }, { type: 'gone' }));
    const E4 = '44444444-4444-4444-8444-444444444444';
    snapshot.entries.push(entry(E4, { heading: 'boom' }, { schema_version: 1 }));

    const result = await build();

    expect(result.status).toBe('delivered');
    expect(result.omitted).toEqual([
      { entryId: E2, requestIds: ['r2'], error: { code: 'upcast_failed', reason: 'version_ahead', revisionSchemaVersion: 3, currentSchemaVersion: 2 } },
      { entryId: E3, requestIds: ['r3'], error: { code: 'unknown_type', type: 'gone' } },
      { entryId: E4, requestIds: [], error: { code: 'upcast_failed', reason: 'transform_failed', revisionSchemaVersion: 1, currentSchemaVersion: 2, atVersion: 1 } },
    ]);
    // E1 still links to E2, which is now left out.
    expect((result.bundle!.entries['article']![0]!.data as { related: unknown }).related).toEqual({ entry: null });
  });

  it.each([
    ['a filename with a backslash', { filename: 'a\\b.jpg', original_path: `${TENANT}/${A1}/a\\b.jpg` }],
    ['a filename with a control character', { filename: 'a\u0001.jpg', original_path: `${TENANT}/${A1}/a\u0001.jpg` }],
    ['an original path that is not {tenant_id}/{asset_id}/{filename}', { original_path: `${TENANT}/${A1}/../x/a.jpg` }],
  ])('omits an entry whose asset has %s, and copies nothing for it', async (_name, o) => {
    snapshot.assets = [asset(A1, o)];

    const result = await build();

    expect(result.status).toBe('delivered');
    expect(result.omitted).toEqual([{ entryId: E1, requestIds: ['r1'], error: { code: 'asset_path_invalid', assetId: A1 } }]);
    expect(mediaOps()).toEqual([]);
  });
});

describe('buildRelease: fallback to the previous projection (§7.1, plan M3-05)', () => {
  // E2's revision no longer projects (title is required) after, say, a faulty deploy.
  const failingE2 = (o: Partial<SnapEntry> = {}) => entry(E2, { pic: { _ref: A2, _kind: 'asset', alt: '' } }, { refs: [picRef(A2)], ...o });
  /** E2 as release 2 delivered it: built from `revisionId`, a public image A2. */
  const previousE2 = (revisionId: string) => ({
    id: E2,
    revisionId,
    contentHash: 'h'.repeat(64),
    slug: 's-2222',
    title: 'Tvö áður',
    sortAt: null,
    firstPublishedAt: '2026-11-01T10:00:00.000Z',
    lastPublishedAt: '2026-11-01T10:00:00.000Z',
    schemaVersion: 2,
    data: { title: 'Tvö áður', pic: { id: A2, url: `https://media.test/prufa/${A2}/a.jpg` }, related: null },
  });
  const withPrevious = (entries: Record<string, unknown[]>) => {
    mem.put('delivery/prufa/releases/2.json', { format: 1, tenant: 'prufa', release: 2, generatedAt: STAMP, entries });
    mem.put('delivery/prufa/current.json', OLD_POINTER);
    previous = { id: 'prev', number: 2, bundle_path: 'prufa/releases/2.json', status: 'delivered' };
  };
  const ids = (b: Bundle | undefined) => Object.values(b!.entries).flat().map((e) => e.id);

  beforeEach(() => {
    snapshot.entries[1] = failingE2();
    snapshot.assets = [asset(A1), asset(A2, { public_path: `prufa/${A2}/a.jpg` })];
  });

  it('reuses the previous record when it was built from the published revision and its references are allowed', async () => {
    const prev = previousE2(snapshot.entries[1]!.revision_id);
    withPrevious({ article: [prev] });

    const result = await build();

    expect(result.status).toBe('delivered');
    expect(result.bundle!.entries['article']).toEqual([expect.objectContaining({ id: E1 }), prev]);
    // E2 is in the release, so E1's link to it resolves.
    expect((result.bundle!.entries['article']![0]!.data as { related: { entry: { id: string } } }).related.entry.id).toBe(E2);
    expect(result.omitted).toEqual([]);
    const fallback = [
      { entryId: E2, requestIds: ['r2'], error: { code: 'projection_failed', issues: [expect.objectContaining({ path: ['title'] })] }, fromRelease: 2 },
    ];
    expect(result.fallback).toEqual(fallback);
    const finish = finishCalls()[0]!;
    expect(finish.p_status).toBe('delivered');
    expect(finish.p_error).toEqual({ fallback });
    expect(finish.p_request_ids).toEqual(['r1', 'r2', 'r3']);
    expect(alertMock).toHaveBeenCalledTimes(1);
    expect(alertMock).toHaveBeenCalledWith('release.entry_fallback', { tenantId: TENANT, releaseId: RELEASE, number: 3, fallback });
  });

  // Media library L3: the fallback reuses the earlier record as it was. A record written before
  // caption and credit were delivered keeps its image without them, though the file has both now.
  it('reuses a record from before captions were delivered as it was, adding no caption or credit', async () => {
    const prev = previousE2(snapshot.entries[1]!.revision_id);
    withPrevious({ article: [prev] });
    snapshot.assets = [asset(A1), asset(A2, { public_path: `prufa/${A2}/a.jpg`, caption: 'Nýr myndatexti', credit: 'Anna' })];

    const result = await build();

    expect(result.status).toBe('delivered');
    const reused = result.bundle!.entries['article']!.find((e) => e.id === E2)!;
    expect(reused).toEqual(prev);
    expect(reused.data['pic']).not.toHaveProperty('caption');
    expect(reused.data['pic']).not.toHaveProperty('credit');
  });

  it('covers a failure before projection too (a revision that cannot be upcast after a transform deploy)', async () => {
    snapshot.entries[1] = entry(E2, { heading: 'boom' }, { schema_version: 1, refs: [] });
    withPrevious({ article: [previousE2(snapshot.entries[1].revision_id)] });

    const result = await build();

    expect(ids(result.bundle)).toEqual([E1, E2]);
    expect(result.fallback).toEqual([expect.objectContaining({ entryId: E2, error: expect.objectContaining({ code: 'upcast_failed' }) })]);
  });

  it('refuses when the published revision differs from the previous record\'s: the entry is left out', async () => {
    withPrevious({ article: [previousE2('ffffffff-0000-4000-8000-000000000000')] });

    const result = await build();

    expect(ids(result.bundle)).toEqual([E1]);
    expect((result.bundle!.entries['article']![0]!.data as { related: unknown }).related).toEqual({ entry: null });
    expect(result.fallback).toBeUndefined();
    expect(result.omitted).toEqual([expect.objectContaining({ entryId: E2, requestIds: ['r2'] })]);
    expect(finishCalls()[0]!.p_error).toEqual({ omitted: result.omitted });
    expect(alertMock).toHaveBeenCalledWith('release.entry_omitted', expect.objectContaining({ omitted: result.omitted }));
    expect(alertMock).not.toHaveBeenCalledWith('release.entry_fallback', expect.anything());
  });

  it('refuses when a referenced asset is archived now', async () => {
    snapshot.assets = [asset(A1), asset(A2, { public_path: `prufa/${A2}/a.jpg`, archived: true })];
    withPrevious({ article: [previousE2(snapshot.entries[1]!.revision_id)] });

    const result = await build();

    expect(ids(result.bundle)).toEqual([E1]);
    expect(result.omitted.map((o) => o.entryId)).toEqual([E2]);
  });

  it('refuses when a referenced entry is no longer published (absent from the snapshot)', async () => {
    snapshot.entries[1] = failingE2({ refs: [picRef(A2), relRef(E3)] });
    withPrevious({ article: [previousE2(snapshot.entries[1].revision_id)] });

    const result = await build();

    expect(ids(result.bundle)).toEqual([E1]);
    expect(result.omitted.map((o) => o.entryId)).toEqual([E2]);
  });

  it('refuses when a referenced entry is left out of this release, and the refusal cascades', async () => {
    // E3 fails and has no previous record; E2 (failing, same revision) references E3; E1 references E2.
    snapshot.entries[1] = failingE2({ refs: [picRef(A2), relRef(E3)] });
    snapshot.entries.push(entry(E3, {}));
    withPrevious({ article: [previousE2(snapshot.entries[1].revision_id)] });

    const result = await build();

    expect(ids(result.bundle)).toEqual([E1]);
    expect(result.omitted.map((o) => o.entryId)).toEqual([E2, E3]);
    expect((result.bundle!.entries['article']![0]!.data as { related: unknown }).related).toEqual({ entry: null });
  });

  it('two failed entries that reference each other both fall back when both qualify', async () => {
    snapshot.entries[1] = failingE2({ refs: [picRef(A2), relRef(E3)] });
    snapshot.entries.push(entry(E3, {}, { refs: [relRef(E2)] }));
    const prev3 = { ...previousE2(snapshot.entries[2]!.revision_id), id: E3, slug: 's-3333' };
    withPrevious({ article: [previousE2(snapshot.entries[1].revision_id), prev3] });

    const result = await build();

    expect(ids(result.bundle)).toEqual([E1, E2, E3]);
    expect(result.fallback!.map((f) => f.entryId)).toEqual([E2, E3]);
  });

  it('never adds an entry the database does not publish now, whatever the previous release contained', async () => {
    // E3 was in release 2 but is unpublished, archived or was never published: not in the snapshot.
    withPrevious({ article: [previousE2(snapshot.entries[1]!.revision_id), { ...previousE2('x'), id: E3 }] });

    const result = await build();

    expect(ids(result.bundle)).toEqual([E1, E2]);
    expect(result.fallback!.map((f) => f.entryId)).toEqual([E2]);
  });

  it('reuses only a record of the same type', async () => {
    withPrevious({ pair: [previousE2(snapshot.entries[1]!.revision_id)] });

    const result = await build();

    expect(ids(result.bundle)).toEqual([E1]);
    expect(result.omitted.map((o) => o.entryId)).toEqual([E2]);
  });

  it('copies a reused record\'s media that is not public yet', async () => {
    snapshot.assets = [asset(A1), asset(A2)];
    withPrevious({ article: [previousE2(snapshot.entries[1]!.revision_id)] });

    const result = await build();

    expect(ids(result.bundle)).toEqual([E1, E2]);
    expect(finishCalls()[0]!.p_public_assets).toEqual([
      { id: A1, public_path: `prufa/${A1}/a.jpg` },
      { id: A2, public_path: `prufa/${A2}/a.jpg` },
    ]);
  });

  it('a release that fails afterwards records its fallback entries in its error', async () => {
    withPrevious({ article: [previousE2(snapshot.entries[1]!.revision_id)] });
    mem.fail.upload = (p) => p.endsWith('3.json');

    const result = await build();

    expect(result.status).toBe('failed');
    expect(finishCalls()[0]!.p_error).toMatchObject({ code: 'build_failed', step: 'bundle_upload', fallback: [expect.objectContaining({ entryId: E2 })] });
  });
});

describe('buildRelease: public objects are recorded before they are written (plan M3-06)', () => {
  const recordCalls = () => calls.filter((c) => c.fn === 'worker_record_release_media').map((c) => c.args);
  const waits: number[] = [];
  const sleep = async (ms: number) => {
    waits.push(ms);
  };
  const buildWithSleep = () => buildRelease(TENANT, { storage: mem.storage, mediaUrl, now, clock, sleep });
  beforeEach(() => {
    waits.length = 0;
  });

  it('records every referenced asset, public or not, before any copy or upload', async () => {
    snapshot.entries.push(entry(E3, { title: 'Þrjú', pic: { _ref: A2, _kind: 'asset', alt: 'b' } }, { refs: [picRef(A2)] }));
    snapshot.assets = [asset(A1), asset(A2, { public_path: `prufa/${A2}/a.jpg` })];
    let opsAtRecord: string[] | undefined;
    const record = handlers.worker_record_release_media!;
    handlers.worker_record_release_media = (args) => {
      opsAtRecord = [...mem.ops];
      return record(args);
    };

    const result = await buildWithSleep();

    expect(result.status).toBe('delivered');
    expect(result.omitted).toEqual([]);
    expect(recordCalls()).toEqual([{ p_release_id: RELEASE, p_asset_ids: [A1, A2] }]);
    expect(opsAtRecord).toEqual([]);
    // Only the asset without a public object is copied.
    expect(mediaOps()).toEqual(published(A1));
  });

  it('records an empty list for a release without media, and an archived asset is not recorded', async () => {
    snapshot.assets = [asset(A1, { archived: true })];

    await buildWithSleep();

    expect(recordCalls()).toEqual([{ p_release_id: RELEASE, p_asset_ids: [] }]);
  });

  it('copies an asset the record says has no public object, even when the snapshot had a public path (a sweep deleted it)', async () => {
    snapshot.assets = [asset(A1, { public_path: `prufa/${A1}/a.jpg` })];
    handlers.worker_record_release_media = () => ({ data: [{ asset_id: A1, copy: true, deleting: false }] });

    const result = await buildWithSleep();

    expect(result.status).toBe('delivered');
    expect(mediaOps()).toEqual(published(A1));
    expect(finishCalls()[0]!.p_public_assets).toEqual([{ id: A1, public_path: `prufa/${A1}/a.jpg` }]);
  });

  it('waits while a sweep is deleting the media, records again, then copies', async () => {
    let n = 0;
    handlers.worker_record_release_media = () => ({ data: [{ asset_id: A1, copy: true, deleting: ++n < 3 }] });

    const result = await buildWithSleep();

    expect(result.status).toBe('delivered');
    expect(recordCalls()).toHaveLength(3);
    expect(waits).toEqual([RECORD_MEDIA_WAIT_MS, RECORD_MEDIA_WAIT_MS]);
    expect(mem.ops.slice(0, 2)).toEqual(published(A1));
  });

  it('fails the release, writing nothing, when the media is still being deleted after the last attempt', async () => {
    handlers.worker_record_release_media = () => ({ data: [{ asset_id: A1, copy: true, deleting: true }] });

    const result = await buildWithSleep();

    expect(result.status).toBe('failed');
    expect(recordCalls()).toHaveLength(RECORD_MEDIA_ATTEMPTS);
    expect(waits).toHaveLength(RECORD_MEDIA_ATTEMPTS - 1);
    expect(mem.ops).toEqual([]);
    expect(finishCalls()).toEqual([expect.objectContaining({ p_status: 'failed', p_error: expect.objectContaining({ step: 'record_media' }) })]);
  });

  it('fails the release, writing nothing, when the record is refused or answers for other assets', async () => {
    handlers.worker_record_release_media = () => ({ error: { code: 'P0001', message: 'forbidden' } });
    expect((await buildWithSleep()).status).toBe('failed');
    expect(mem.ops).toEqual([]);

    calls.length = 0;
    clockReads = 0;
    handlers.worker_record_release_media = () => ({ data: [{ asset_id: A2, copy: true, deleting: false }] });
    expect((await buildWithSleep()).status).toBe('failed');
    expect(mem.ops).toEqual([]);
    expect(finishCalls()[0]!.p_error).toMatchObject({ step: 'record_media' });
  });
});

// Decision 107 (spec §7.1): a release records the versions its snapshot read (the database stores
// them, api.worker_release_snapshot_v2) and the entries whose delivered record it changed.
describe('buildRelease: what the release changed and read (decision 107)', () => {
  const recorded = () => calls.filter((c) => c.fn === 'worker_record_release_changes').map((c) => c.args);

  it("a tenant's first release records every entry as added, with its hash in the bundle", async () => {
    const { bundle } = await build();
    const [one, two] = bundle!.entries['article']!;
    expect(recorded()).toEqual([
      {
        p_release_id: RELEASE,
        p_left_out: [],
        p_changes: [
          { entry_id: E1, change: 'added', content_hash: one!.contentHash },
          { entry_id: E2, change: 'added', content_hash: two!.contentHash },
        ],
      },
    ]);
  });

  it('against the previous bundle: changed, added and removed entries, and nothing for an unchanged one', async () => {
    const first = (await build()).bundle!;
    const [one, two] = first.entries['article']!;
    // The previous release held E1 as it is now, E2 with other content, and E3, which is gone.
    mem = memoryStorage();
    mem.objects.set(`media-private/${TENANT}/${A1}/a.jpg`, { body: ORIGINAL });
    mem.put('delivery/prufa/releases/2.json', {
      format: 1,
      tenant: 'prufa',
      release: 2,
      generatedAt: STAMP,
      entries: { article: [one, { ...two!, contentHash: 'sha256:older' }], blurb: [{ ...two!, id: E3 }] },
    });
    mem.put('delivery/prufa/current.json', OLD_POINTER);
    previous = { id: 'prev', number: 2, bundle_path: 'prufa/releases/2.json', status: 'delivered' };
    calls.length = 0;
    clockReads = 0;

    expect((await build()).status).toBe('delivered');
    expect(recorded()).toEqual([
      {
        p_release_id: RELEASE,
        p_left_out: [],
        p_changes: [
          { entry_id: E2, change: 'changed', content_hash: two!.contentHash },
          { entry_id: E3, change: 'removed', content_hash: null },
        ],
      },
    ]);
  });

  it('a release that changes nothing records an empty list', async () => {
    const first = (await build()).bundle!;
    mem = memoryStorage();
    mem.objects.set(`media-private/${TENANT}/${A1}/a.jpg`, { body: ORIGINAL });
    mem.put('delivery/prufa/releases/2.json', { ...first, release: 2 });
    mem.put('delivery/prufa/current.json', OLD_POINTER);
    previous = { id: 'prev', number: 2, bundle_path: 'prufa/releases/2.json', status: 'delivered' };
    calls.length = 0;
    clockReads = 0;

    expect((await build()).status).toBe('delivered');
    expect(recorded()).toEqual([{ p_release_id: RELEASE, p_left_out: [], p_changes: [] }]);
  });

  // The release holds the old details of the files such an entry uses, or none: it must not count as
  // having delivered the versions its snapshot read.
  it('names the files of an entry it left out, and of one it served from the previous projection', async () => {
    snapshot.entries[1] = entry(E2, { pic: { _ref: A2, _kind: 'asset', alt: '' } }, { refs: [picRef(A2)] });
    snapshot.assets = [asset(A1), asset(A2, { public_path: `prufa/${A2}/a.jpg` })];
    const omitting = await build();
    expect(omitting.omitted.map((o) => o.entryId)).toEqual([E2]);
    expect(recorded().map((r) => r.p_left_out)).toEqual([[A2]]);

    const [one] = omitting.bundle!.entries['article']!;
    mem = memoryStorage();
    mem.objects.set(`media-private/${TENANT}/${A1}/a.jpg`, { body: ORIGINAL });
    mem.put('delivery/prufa/releases/2.json', {
      format: 1,
      tenant: 'prufa',
      release: 2,
      generatedAt: STAMP,
      entries: { article: [one, { ...one!, id: E2, revisionId: snapshot.entries[1]!.revision_id, data: { title: 'Áður', pic: null, related: null } }] },
    });
    mem.put('delivery/prufa/current.json', OLD_POINTER);
    previous = { id: 'prev', number: 2, bundle_path: 'prufa/releases/2.json', status: 'delivered' };
    calls.length = 0;
    clockReads = 0;
    const reusing = await build();
    expect(reusing.fallback?.map((f) => f.entryId)).toEqual([E2]);
    expect(recorded().map((r) => r.p_left_out)).toEqual([[A2]]);
  });

  it('records the changes once the bundle is verified and the pointer checks have passed, and before the pointer is written', async () => {
    let opsWhenRecorded: string[] = [];
    let callsWhenRecorded: string[] = [];
    handlers.worker_record_release_changes = (args) => {
      opsWhenRecorded = [...mem.ops];
      callsWhenRecorded = calls.map((c) => c.fn);
      return { data: (args.p_changes as unknown[]).length };
    };
    await build();
    // The bundle written and read back, the current pointer read (none yet), and nothing written to it.
    expect(opsWhenRecorded).toEqual([
      ...published(A1),
      'upload delivery/prufa/releases/3.json',
      'download delivery/prufa/releases/3.json',
      'download delivery/prufa/current.json',
    ]);
    expect(callsWhenRecorded.slice(-2)).toEqual(['worker_pointer_check', 'worker_record_release_changes']);
  });

  // A release the sweep failed as stale is refused by the pointer check, as before this step existed.
  it('a release that is no longer building is refused by the pointer check, before anything is recorded', async () => {
    handlers.worker_pointer_check = () => ({ data: [{ building: false, latest_delivered: null }] });

    const result = await build();

    expect(result.status).toBe('failed');
    expect(finishCalls()[0]!.p_error).toMatchObject({ code: 'pointer_refused', step: 'pointer_check', pointerWritten: false });
    expect(recorded()).toEqual([]);
  });

  it('writes no pointer past the deadline, even when recording the changes is what took the time', async () => {
    handlers.worker_record_release_changes = (args) => {
      clockAt = POINTER_DEADLINE_MS;
      return { data: (args.p_changes as unknown[]).length };
    };

    const result = await build();

    expect(result.status).toBe('failed');
    expect(finishCalls()[0]!.p_error).toMatchObject({ code: 'pointer_refused', step: 'pointer_deadline', pointerWritten: false });
    expect(mem.objects.has('delivery/prufa/current.json')).toBe(false);
  });

  it('a record that fails fails the build at its own step, with no pointer written', async () => {
    handlers.worker_record_release_changes = () => ({ error: { code: 'P0001', message: 'forbidden' } });

    const result = await build();

    expect(result.status).toBe('failed');
    expect(finishCalls()).toHaveLength(1);
    expect(finishCalls()[0]).toMatchObject({ p_status: 'failed', p_request_ids: null });
    expect(finishCalls()[0]!.p_error).toMatchObject({ code: 'build_failed', step: 'record_changes', pointerWritten: false });
    expect(mem.objects.has('delivery/prufa/current.json')).toBe(false);
    // The current pointer was read (the check before the record); nothing was written to it.
    expect(mem.ops.filter((o) => o.includes('current.json'))).toEqual(['download delivery/prufa/current.json']);
    expect(calls.map((c) => c.fn)).not.toContain('worker_settle_release_inputs');
    expect(alertMock).toHaveBeenCalledWith('release.failed', expect.objectContaining({ step: 'record_changes', pointerWritten: false }));
  });

  it('settles what the release read only once it is delivered', async () => {
    await build();
    const names = calls.map((c) => c.fn);
    expect(calls.filter((c) => c.fn === 'worker_settle_release_inputs').map((c) => c.args)).toEqual([{ p_release_id: RELEASE }]);
    expect(names.indexOf('worker_settle_release_inputs')).toBeGreaterThan(names.indexOf('worker_finish_release'));
  });

  it('a build that fails settles nothing', async () => {
    mem.fail.upload = (p) => p.endsWith('current.json');
    expect((await build()).status).toBe('failed');
    expect(calls.map((c) => c.fn)).not.toContain('worker_settle_release_inputs');
  });

  it('a failing settle is logged and the release stays delivered: it is batching bookkeeping only', async () => {
    handlers.worker_settle_release_inputs = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());

    const result = await build();

    expect(result.status).toBe('delivered');
    expect(finishCalls()).toHaveLength(1);
    expect(finishCalls()[0]).toMatchObject({ p_status: 'delivered' });
    expect(alertMock).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('could not be settled'), expect.anything());
  });
});

describe('buildRelease: busy and failures', () => {
  it('returns busy when a build is running (begin_release returns a row of nulls)', async () => {
    handlers.worker_begin_release = () => ({ data: { id: null, tenant_id: null, number: null, status: null } });

    expect(await build()).toEqual({ status: 'busy', omitted: [] });
    expect(calls.map((c) => c.fn)).toEqual(['worker_begin_release']);
    expect(mem.ops).toEqual([]);
  });

  const expectFailed = async (step: string, pointerWritten: boolean | null, code = 'build_failed') => {
    const result = await build();
    expect(result).toMatchObject({ status: 'failed', releaseId: RELEASE, number: 3 });
    const finish = finishCalls();
    expect(finish).toHaveLength(1);
    expect(finish[0]).toMatchObject({ p_status: 'failed', p_bundle_path: null, p_request_ids: null, p_public_assets: null });
    expect(finish[0]!.p_error).toMatchObject({ code, step, pointerWritten });
    expect(alertMock).toHaveBeenCalledWith('release.failed', expect.objectContaining({ tenantId: TENANT, releaseId: RELEASE, code, step, pointerWritten }));
    return result;
  };

  // M3-02: the database schedules the tenant's next build; when it scheduled none, the platform
  // admin is alerted once more, that the build retries are exhausted.
  it('a failed build whose retries are left raises release.failed only', async () => {
    mem.fail.upload = (p) => p.endsWith('.json');
    await expectFailed('bundle_upload', false);
    expect(calls.filter((c) => c.fn === 'worker_release_retry').map((c) => c.args)).toEqual([{ p_release_id: RELEASE }]);
    expect(alertMock.mock.calls.map((c) => c[0])).toEqual(['release.failed']);
  });

  it('a failed build that exhausts the retries (24 hours after the first failure) also raises release.retries_exhausted', async () => {
    mem.fail.upload = (p) => p.endsWith('.json');
    handlers.worker_release_retry = () => ({ data: [{ status: 'failed', next_attempt_at: null, retries_exhausted: true }] });
    await expectFailed('bundle_upload', false);
    expect(alertMock.mock.calls).toEqual([
      ['release.failed', expect.objectContaining({ releaseId: RELEASE })],
      ['release.retries_exhausted', { tenantId: TENANT, releaseId: RELEASE, number: 3 }],
    ]);
  });

  it('a failing read of the build retry is logged and does not change the result', async () => {
    mem.fail.upload = (p) => p.endsWith('.json');
    handlers.worker_release_retry = () => ({ error: { code: '08006', message: 'connection failure' } });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expectFailed('bundle_upload', false);
    expect(alertMock.mock.calls.map((c) => c[0])).toEqual(['release.failed']);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('could not be read'), expect.anything());
    logged.mockRestore();
  });

  it('a pointer upload failure leaves the pointer at the old release and fails the release', async () => {
    mem.put('delivery/prufa/current.json', OLD_POINTER);
    mem.fail.upload = (p) => p.endsWith('current.json');

    await expectFailed('pointer_upload', false);
    expect(mem.json<Pointer>('delivery/prufa/current.json').release).toBe(2);
  });

  // Task 20 quality r1, Minor 1: the other two states of pointerWritten.
  it('a pointer upload that throws after the object was stored records the pointer as written', async () => {
    const upload = mem.storage.upload;
    mem.storage.upload = async (bucket, path, body, o) => {
      await upload(bucket, path, body, o);
      if (path.endsWith('current.json')) throw new Error('connection reset after the write');
    };

    await expectFailed('pointer_upload', true);
    expect(mem.json<Pointer>('delivery/prufa/current.json').release).toBe(3);
  });

  it('a pointer upload failure whose read-back also fails records pointerWritten as unknown (null)', async () => {
    mem.put('delivery/prufa/current.json', OLD_POINTER);
    mem.fail.upload = (p) => p.endsWith('current.json');
    let pointerReads = 0;
    mem.fail.download = (p) => p.endsWith('current.json') && ++pointerReads > 1;

    await expectFailed('pointer_upload', null);
  });

  it('a bundle that reads back different fails before the pointer is written', async () => {
    mem.tamper.download = (p, body) => (p.endsWith('3.json') ? new Uint8Array([...body, 32]) : body);

    await expectFailed('bundle_verify', false);
    expect(mem.ops.some((o) => o.includes('current.json'))).toBe(false);
  });

  it('a pointer that reads back another release fails the release; the pointer was written', async () => {
    mem.tamper.download = (p, body) =>
      p.endsWith('current.json') ? new TextEncoder().encode(new TextDecoder().decode(body).replace('"release":3', '"release":2')) : body;

    await expectFailed('pointer_verify', true);
  });

  it.each([
    ['cannot be read', () => (mem.fail.download = (p: string) => p.endsWith('a.jpg'))],
    ['cannot be written', () => (mem.fail.upload = (p: string) => p.endsWith('a.jpg'))],
    ['has no public copy (S35)', () => mem.objects.set(`media-private/${TENANT}/${A1}/a.jpg`, { body: new Uint8Array([1]) })],
  ])('a file that %s fails the release, and nothing of it is public', async (_name, arrange) => {
    arrange();
    await expectFailed('copy_media', false);
    expect(mem.ops.some((o) => o.includes('delivery/'))).toBe(false);
    expect(mem.objects.has(`media-public/prufa/${A1}/a.jpg`)).toBe(false);
  });

  it('a bundle upload failure fails the release', async () => {
    mem.fail.upload = (p) => p.endsWith('3.json');
    await expectFailed('bundle_upload', false);
  });

  it('a previous bundle that cannot be read fails the release (an alert, as before Task 30)', async () => {
    previous = { id: 'prev', number: 2, bundle_path: 'prufa/releases/2.json', status: 'delivered' };
    await expectFailed('previous_bundle', false);
    expect(mem.ops).toEqual(['download delivery/prufa/releases/2.json']);
  });

  it('a tenant without a module fails the release (nothing is withdrawn)', async () => {
    handlers.worker_release_snapshot_v2 = () => ({
      data: { release: { id: RELEASE, tenant_id: TENANT, number: 3, status: 'building' }, tenant: { id: TENANT, slug: 'onnur' }, ...snapshot },
    });
    await expectFailed('module', false);
  });

  it('a finish that fails after the pointer moved marks the release failed and leaves the pointer as it is (no repair)', async () => {
    withPreviousRelease();
    let first = true;
    handlers.worker_finish_release = () => {
      if (first) {
        first = false;
        return { error: { code: '57014', message: 'canceling statement due to statement timeout' } };
      }
      return { data: null };
    };
    const result = await build();
    expect(result.status).toBe('failed');
    const finish = finishCalls();
    expect(finish.map((f) => f.p_status)).toEqual(['delivered', 'failed']);
    expect(finish[1]!.p_error).toMatchObject({ code: 'build_failed', step: 'finish', pointerWritten: true });
    // Decision 37.1 (d): the pointer stays at 3; it is never written back to 2.
    expect(mem.json<Pointer>('delivery/prufa/current.json').release).toBe(3);
    expect(mem.ops.filter((o) => o === 'upload delivery/prufa/current.json')).toHaveLength(1);
    expect(alertMock).toHaveBeenCalledWith('release.failed', expect.objectContaining({ step: 'finish', pointerWritten: true }));
  });
});

// Decisions 36.2 and 37.1: the pointer only ever moves forward, and a release the sweep failed as
// stale is never revived.
describe('buildRelease: the pointer only moves forward', () => {
  const expectRefused = async (step: string) => {
    const result = await build();
    expect(result).toMatchObject({ status: 'failed', releaseId: RELEASE, number: 3 });
    // current.json is unchanged: never uploaded.
    expect(mem.ops).not.toContain('upload delivery/prufa/current.json');
    expect(mem.json<Pointer>('delivery/prufa/current.json')).toEqual(OLD_POINTER);
    expect(finishCalls()).toEqual([
      expect.objectContaining({ p_status: 'failed', p_request_ids: null, p_public_assets: null }),
    ]);
    expect(finishCalls()[0]!.p_error).toMatchObject({ code: 'pointer_refused', step, pointerWritten: false });
    expect(alertMock).toHaveBeenCalledWith(
      'release.failed',
      expect.objectContaining({ tenantId: TENANT, releaseId: RELEASE, number: 3, code: 'pointer_refused', step, pointerWritten: false }),
    );
    return result;
  };

  beforeEach(() => withPreviousRelease());

  it(`(a) once ${POINTER_DEADLINE_MS} ms have passed since begin_release, no pointer is written`, async () => {
    expect(POINTER_DEADLINE_MS).toBe(270_000);
    clockAt = POINTER_DEADLINE_MS;
    await expectRefused('pointer_deadline');
  });

  it('(a) just before the deadline the pointer is written', async () => {
    clockAt = POINTER_DEADLINE_MS - 1;
    expect((await build()).status).toBe('delivered');
    expect(mem.json<Pointer>('delivery/prufa/current.json').release).toBe(3);
  });

  it('(b) a release that is no longer building (the sweep failed it) writes no pointer', async () => {
    handlers.worker_pointer_check = () => ({ data: [{ building: false, latest_delivered: 2 }] });
    await expectRefused('pointer_check');
  });

  it.each([3, 4])('(b) a delivered release numbered %i (≥ 3) writes no pointer', async (n) => {
    handlers.worker_pointer_check = () => ({ data: [{ building: true, latest_delivered: n }] });
    await expectRefused('pointer_check');
  });

  it('(b) a check that cannot be made writes no pointer', async () => {
    handlers.worker_pointer_check = () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    const result = await build();
    expect(result.status).toBe('failed');
    expect(mem.json<Pointer>('delivery/prufa/current.json')).toEqual(OLD_POINTER);
    expect(finishCalls()[0]!.p_error).toMatchObject({ code: 'build_failed', step: 'pointer_check', pointerWritten: false });
  });

  it.each([3, 9])('(c) a current pointer that already names release %i (≥ 3) is not replaced', async (n) => {
    const newer = { ...OLD_POINTER, release: n, bundle: `releases/${n}.json` };
    mem.put('delivery/prufa/current.json', newer);
    const result = await build();
    expect(result.status).toBe('failed');
    expect(mem.ops).not.toContain('upload delivery/prufa/current.json');
    expect(mem.json<Pointer>('delivery/prufa/current.json')).toEqual(newer);
    expect(finishCalls()[0]!.p_error).toMatchObject({ code: 'pointer_refused', step: 'pointer_current', pointerWritten: false });
  });

  it('(c) a current pointer that cannot be read, while a delivered release exists, is not replaced', async () => {
    mem.objects.delete('delivery/prufa/current.json');
    const result = await build();
    expect(result.status).toBe('failed');
    expect(mem.ops).not.toContain('upload delivery/prufa/current.json');
    expect(finishCalls()[0]!.p_error).toMatchObject({ code: 'build_failed', step: 'pointer_current', pointerWritten: false });
  });

  it('(c) a current pointer of another tenant is not replaced', async () => {
    mem.put('delivery/prufa/current.json', { ...OLD_POINTER, tenant: 'onnur' });
    expect((await build()).status).toBe('failed');
    expect(mem.ops).not.toContain('upload delivery/prufa/current.json');
    expect(finishCalls()[0]!.p_error).toMatchObject({ step: 'pointer_current' });
  });

  it('a finish refused after the pointer was written (the sweep failed the release) is a failed build with its own alert; the pointer stays', async () => {
    handlers.worker_finish_release = () => ({ error: { code: 'P0001', message: 'forbidden' } });

    const result = await build();

    expect(result).toMatchObject({ status: 'failed', releaseId: RELEASE, number: 3 });
    // The release is not building any more: nothing tries to finish it again.
    expect(finishCalls().map((f) => f.p_status)).toEqual(['delivered']);
    // Decision 37.1 (d): no repair. The pointer stays at 3; the requests stay unlinked, so the
    // next sweep builds a newer release.
    expect(mem.json<Pointer>('delivery/prufa/current.json').release).toBe(3);
    expect(mem.ops.filter((o) => o === 'upload delivery/prufa/current.json')).toHaveLength(1);
    expect(alertMock).toHaveBeenCalledTimes(1);
    expect(alertMock).toHaveBeenCalledWith(
      'release.finish_refused',
      expect.objectContaining({ tenantId: TENANT, releaseId: RELEASE, number: 3, code: 'finish_refused', step: 'finish', pointerWritten: true }),
    );
  });

  it('when the failed marking is refused as well (the release was failed as stale), the build logs it and is not retried', async () => {
    mem.fail.download = (p) => p.endsWith('a.jpg');
    handlers.worker_finish_release = () => ({ error: { code: 'P0001', message: 'forbidden' } });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore()); // also when an assertion below fails

    const result = await build();

    expect(result.status).toBe('failed');
    expect(finishCalls().map((f) => f.p_status)).toEqual(['failed']);
    expect(alertMock).toHaveBeenCalledWith('release.failed', expect.objectContaining({ step: 'copy_media', pointerWritten: false }));
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('could not be marked failed'), expect.anything());
  });
});

describe('buildRelease: what is stored', () => {
  // Task 20 quality r1, Minor 6: a mass-invalid tenant does not bloat releases.error.
  it(`keeps the details of the first ${MAX_STORED_OMISSION_DETAILS} omitted entries, and only the code of the rest`, async () => {
    const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    snapshot.entries = Array.from({ length: MAX_STORED_OMISSION_DETAILS + 5 }, (_, i) => entry(id(i), { title: 'x' }, { type: 'gone' }));
    snapshot.requests = [];

    const result = await build();

    expect(result.status).toBe('delivered');
    expect(result.omitted).toHaveLength(MAX_STORED_OMISSION_DETAILS + 5);
    const stored = (finishCalls()[0]!.p_error as { omitted: Array<{ entryId: string; error: unknown }> }).omitted;
    // Every omitted entry is stored (publication status needs each), the details only for the first ones.
    expect(stored.map((o) => o.entryId)).toEqual(result.omitted.map((o) => o.entryId));
    expect(stored[0]!.error).toEqual({ code: 'unknown_type', type: 'gone' });
    expect(stored[MAX_STORED_OMISSION_DETAILS - 1]!.error).toEqual({ code: 'unknown_type', type: 'gone' });
    expect(stored[MAX_STORED_OMISSION_DETAILS]!.error).toEqual({ code: 'unknown_type' });
    expect((alertMock.mock.calls[0]![1] as { omitted: unknown }).omitted).toEqual(stored);
  });

  // Task 20 quality r1, Minor 7.
  it('throws before beginning when no mediaUrl is given and NEXT_PUBLIC_SUPABASE_URL is empty', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    try {
      await expect(buildRelease(TENANT, { storage: mem.storage, now })).rejects.toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
      expect(calls).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('supabaseReleaseStorage', () => {
  const fakeStorage = (o: { uploadError?: unknown; download?: Uint8Array }) => {
    const seen: unknown[] = [];
    const from = (bucket: string) => ({
      upload: async (path: string, body: unknown, options: unknown) => {
        seen.push(['upload', bucket, path, body, options]);
        return { data: o.uploadError ? null : { path }, error: o.uploadError ?? null };
      },
      download: async (path: string) => {
        seen.push(['download', bucket, path]);
        return { data: o.download ? new Blob([new Uint8Array(o.download)]) : null, error: o.download ? null : { message: 'Object not found' } };
      },
    });
    return { seen, client: { storage: { from } } as unknown as Parameters<typeof supabaseReleaseStorage>[0] };
  };

  it('uploads with the exact cache-control header, content type and upsert flag', async () => {
    const { seen, client } = fakeStorage({});
    const body = new Uint8Array([1, 2]);
    await supabaseReleaseStorage(client).upload('delivery', 'p/current.json', body, {
      cacheControl: 'public, max-age=30',
      contentType: 'application/json',
      upsert: true,
    });
    expect(seen).toEqual([
      ['upload', 'delivery', 'p/current.json', body, { contentType: 'application/json', upsert: true, headers: { 'cache-control': 'public, max-age=30' } }],
    ]);
  });

  it('downloads bytes; a missing object throws', async () => {
    const ok = fakeStorage({ download: new Uint8Array([7, 8]) });
    expect(await supabaseReleaseStorage(ok.client).download('delivery', 'x')).toEqual(new Uint8Array([7, 8]));
    await expect(supabaseReleaseStorage(fakeStorage({}).client).download('delivery', 'x')).rejects.toThrow(/Object not found/);
  });

  it('an upload error throws', async () => {
    const { client } = fakeStorage({ uploadError: new Error('The resource already exists') });
    await expect(
      supabaseReleaseStorage(client).upload('delivery', 'x', new Uint8Array(), { cacheControl: 'x', contentType: 'application/json', upsert: false }),
    ).rejects.toThrow(/already exists/);
  });
});

describe('buildRelease: manually ordered types (A12; spec §5.1, §7.2)', () => {
  it("lists a manually ordered type's entries by the snapshot's order_rank, and every other type as the snapshot lists them", async () => {
    snapshot.entries = [
      entry(E1, { title: 'Eitt' }, { order_rank: 2 }),
      entry(E2, { title: 'Tvö' }, { order_rank: 1 }),
      entry(E1.replace(/^1/, '4'), { title: 'Fjögur' }, { type: 'card', schema_version: 1, order_rank: 3 }),
      entry(E2.replace(/^2/, '5'), { title: 'Fimm' }, { type: 'card', schema_version: 1, order_rank: 1 }),
      entry(E3, { title: 'Þrjú' }, { type: 'card', schema_version: 1, order_rank: 2 }),
    ];
    snapshot.assets = [];

    const { status, bundle } = await build();

    expect(status).toBe('delivered');
    expect(bundle!.format).toBe(1);
    expect(bundle!.entries['card']!.map((e) => e.title)).toEqual(['Fimm', 'Þrjú', 'Fjögur']);
    // Not manually ordered: the snapshot's order (by entry id), whatever its ranks say.
    expect(bundle!.entries['article']!.map((e) => e.title)).toEqual(['Eitt', 'Tvö']);
    // The order is in the list only: no record gains a field, and sortAt is left alone.
    for (const e of bundle!.entries['card']!) {
      expect(Object.keys(e)).toEqual(['id', 'revisionId', 'contentHash', 'slug', 'title', 'sortAt', 'firstPublishedAt', 'lastPublishedAt', 'schemaVersion', 'data']);
      expect(e.sortAt).toBeNull();
    }
  });

  it('keeps the snapshot order of a manually ordered type when the database gives no ranks (before the A12 migration)', async () => {
    snapshot.entries = [entry(E1, { title: 'Eitt' }, { type: 'card', schema_version: 1 }), entry(E2, { title: 'Tvö' }, { type: 'card', schema_version: 1 })];
    snapshot.assets = [];

    const { bundle } = await build();

    expect(bundle!.entries['card']!.map((e) => e.title)).toEqual(['Eitt', 'Tvö']);
  });

  it("an entry reused from the previous release keeps its place in the type's order", async () => {
    // Written at a version newer than the type's: it cannot be upcast, so the previous projection of
    // the same revision is reused (§7.1).
    const reused = entry(E3, { title: 'Gamalt' }, { type: 'card', schema_version: 2, order_rank: 1 });
    withPreviousRelease();
    const old = {
      id: E3,
      revisionId: reused.revision_id,
      contentHash: 'h',
      slug: reused.slug,
      title: 'Gamalt',
      sortAt: null,
      firstPublishedAt: '2026-11-01T10:00:00.000Z',
      lastPublishedAt: '2026-11-02T10:00:00.123Z',
      schemaVersion: 1,
      data: { title: 'Gamalt' },
    };
    mem.put('delivery/prufa/releases/2.json', { format: 1, tenant: 'prufa', release: 2, generatedAt: STAMP, entries: { card: [old] } });
    snapshot.entries = [entry(E1, { title: 'Eitt' }, { type: 'card', schema_version: 1, order_rank: 2 }), reused];
    snapshot.assets = [];

    const { status, bundle, fallback } = await build();

    expect(status).toBe('delivered');
    expect(fallback?.map((f) => f.entryId)).toEqual([E3]);
    expect(bundle!.entries['card']!.map((e) => e.id)).toEqual([E3, E1]);
  });
});

// Phase 5, P2 (docs-1.0:docs/plans/2026-12-04-phase5-plan.md §2): independent steps side by side; the same
// writes, read-backs and checks, in the same order.
describe('buildRelease: independent reads side by side (Phase 5, P2)', () => {
  /** Holds the previous bundle's download until `release()` is called. */
  function gatePreviousBundle() {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const download = mem.storage.download.bind(mem.storage);
    mem.storage.download = async (bucket, path) => {
      if (path === 'prufa/releases/2.json') await gate;
      return download(bucket, path);
    };
    return () => release();
  }

  it('asks for the snapshot while the previous bundle is still being read', async () => {
    withPreviousRelease();
    const release = gatePreviousBundle();
    const running = build();
    await vi.waitFor(() => expect(calls.map((c) => c.fn)).toContain('worker_release_snapshot_v2'));
    expect(calls.map((c) => c.fn)).not.toContain('worker_record_release_media');
    release();
    const result = await running;
    expect(result.status).toBe('delivered');
    expect(result.previousBundle?.release).toBe(2);
  });

  it('a failed previous bundle is the failure, reported only once the snapshot has settled', async () => {
    withPreviousRelease();
    mem.fail.download = (path) => path === 'prufa/releases/2.json';
    // The snapshot answers only after the previous bundle has failed: the failure waits for it.
    const events: string[] = [];
    let releaseSnapshot!: () => void;
    const snapshotGate = new Promise<void>((r) => (releaseSnapshot = r));
    const rpc = fakeClient.rpc.getMockImplementation()!;
    fakeClient.rpc.mockImplementation(async (fn, args) => {
      if (fn === 'worker_release_snapshot_v2') {
        const reply = rpc(fn, args);
        await snapshotGate;
        events.push('snapshot settled');
        return reply;
      }
      if (fn === 'worker_finish_release') events.push('finish');
      return rpc(fn, args);
    });
    onTestFinished(() => {
      fakeClient.rpc.mockImplementation(rpc);
    });
    const running = build();
    await vi.waitFor(() => expect(mem.ops).toContain('download delivery/prufa/releases/2.json'));
    await new Promise((r) => setTimeout(r, 20));
    expect(events).toEqual([]);
    releaseSnapshot();
    const result = await running;
    expect(result.status).toBe('failed');
    expect(events).toEqual(['snapshot settled', 'finish']);
    expect(finishCalls()).toEqual([expect.objectContaining({ p_status: 'failed', p_error: expect.objectContaining({ step: 'previous_bundle' }) })]);
    expect(mem.ops.some((op) => op.startsWith('upload'))).toBe(false);
  });

  it('when both fail, the previous release is the failure reported, as when they ran in turn', async () => {
    withPreviousRelease();
    mem.fail.download = (path) => path === 'prufa/releases/2.json';
    handlers.worker_release_snapshot_v2 = () => ({ error: { code: 'XX000', message: 'snapshot failed' } });
    const result = await build();
    expect(result.status).toBe('failed');
    expect(finishCalls()).toEqual([expect.objectContaining({ p_error: expect.objectContaining({ step: 'previous_bundle' }) })]);
  });

  it('a failed snapshot is the failure when the previous release was read', async () => {
    withPreviousRelease();
    handlers.worker_release_snapshot_v2 = () => ({ error: { code: 'XX000', message: 'snapshot failed' } });
    const result = await build();
    expect(result.status).toBe('failed');
    expect(finishCalls()).toEqual([expect.objectContaining({ p_error: expect.objectContaining({ step: 'snapshot' }) })]);
  });

  it('tells onPointerWritten once, after the pointer upload and before its read-back, with the time it returns', async () => {
    withPreviousRelease();
    const told: Array<{ tenantSlug: string; number: number; pointerWrittenAt: number; opsSoFar: string[] }> = [];
    const result = await buildRelease(TENANT, {
      storage: mem.storage,
      mediaUrl,
      now,
      clock,
      onPointerWritten: (w) => told.push({ ...w, opsSoFar: [...mem.ops] }),
    });
    expect(result.status).toBe('delivered');
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ tenantSlug: 'prufa', number: 3, pointerWrittenAt: result.pointerWrittenAt });
    const ops = told[0]!.opsSoFar;
    expect(ops.at(-1)).toBe('upload delivery/prufa/current.json');
    // The read-back and finish come after it, and after the finish the settling of what the release read (decision 107).
    expect(mem.ops.slice(ops.length)).toEqual(['download delivery/prufa/current.json']);
    expect(calls.slice(-2).map((c) => c.fn)).toEqual(['worker_finish_release', 'worker_settle_release_inputs']);
  });

  it('does not tell onPointerWritten when the build fails before the pointer upload', async () => {
    mem.tamper.download = (path, body) => (path === 'prufa/releases/3.json' ? new Uint8Array([...body, 32]) : body);
    const onPointerWritten = vi.fn();
    const result = await buildRelease(TENANT, { storage: mem.storage, mediaUrl, now, clock, onPointerWritten });
    expect(result.status).toBe('failed');
    expect(onPointerWritten).not.toHaveBeenCalled();
  });

  it('an onPointerWritten that throws is logged and changes nothing in the build', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => error.mockRestore());
    const result = await buildRelease(TENANT, {
      storage: mem.storage,
      mediaUrl,
      now,
      clock,
      onPointerWritten: () => {
        throw new Error('boom');
      },
    });
    expect(result.status).toBe('delivered');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('onPointerWritten failed'), expect.any(Error));
  });
});
