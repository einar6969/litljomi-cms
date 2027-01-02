import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null; status?: number };
type Signed = { data: { signedUrl: string } | null; error: { message: string } | null };

const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  tables: {} as Record<string, Answer>,
  /** A table's answer to a listing (`range`), as against `maybeSingle`. */
  lists: {} as Record<string, Answer>,
  /** The answer of `createSignedUrls`. */
  signedMany: { data: [], error: null } as { data: { path: string; signedUrl: string; error: string | null }[] | null; error: { message: string } | null },
  rpc: {} as Record<string, Answer>,
  object: null as { data: Blob | null; error: { message: string } | null } | null,
  signed: { data: { signedUrl: 'http://127.0.0.1:54321/storage/v1/object/sign/media-private/x?token=t' }, error: null } as Signed | ((path: string) => Signed),
  /** The upload's answer, or an error it throws. */
  upload: { error: null } as { error: { message: string } | null } | Error,
  calls: [] as { name: string; args: unknown }[],
  queries: [] as { table: string; columns: string; filters: [string, unknown][] }[],
  storage: [] as { bucket: string; method: string; args: unknown[] }[],
}));

const fake = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    const query = { table, columns: '', filters: [] as [string, unknown][] };
    state.queries.push(query);
    const chain = {
      select: (columns: string) => ((query.columns = columns), chain),
      eq: (column: string, value: unknown) => (query.filters.push([column, value]), chain),
      neq: (column: string, value: unknown) => (query.filters.push([`neq:${column}`, value]), chain),
      is: (column: string, value: unknown) => (query.filters.push([`is:${column}`, value]), chain),
      ilike: (column: string, value: unknown) => (query.filters.push([`ilike:${column}`, value]), chain),
      order: (column: string, options: unknown) => (query.filters.push([`order:${column}`, options]), chain),
      range: async (from: number, to: number) => (query.filters.push(['range', [from, to]]), { data: [], error: null, ...state.lists[table] }),
      maybeSingle: async () => ({ data: null, error: null, ...state.tables[table] }),
    };
    return chain;
  },
  async rpc(name: string, args: unknown) {
    state.calls.push({ name, args });
    return { data: null, error: null, status: 200, ...state.rpc[name] };
  },
  storage: {
    from: (bucket: string) => ({
      download: async (...args: unknown[]) => (state.storage.push({ bucket, method: 'download', args }), state.object),
      info: async () => ({ data: { contentType: 'image/jpeg' }, error: null }),
      createSignedUrl: async (...args: unknown[]) => (
        state.storage.push({ bucket, method: 'createSignedUrl', args }), typeof state.signed === 'function' ? state.signed(args[0] as string) : state.signed
      ),
      createSignedUrls: async (...args: unknown[]) => (state.storage.push({ bucket, method: 'createSignedUrls', args }), state.signedMany),
      upload: async (...args: unknown[]) => {
        state.storage.push({ bucket, method: 'upload', args });
        if (state.upload instanceof Error) throw state.upload;
        return state.upload;
      },
    }),
  },
};
// What the friction record is told (SV-10): the kind and the reason, without the client.
const counted = vi.hoisted(() => [] as unknown[][]);
vi.mock('@/editor/server/friction', () => ({ recordFriction: (_client: unknown, ...pair: unknown[]) => void counted.push(pair) }));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => fake) }));

const { assetPreviewAction, ensureThumbnailAction, pickerFilesAction, registerAssetAction, renameAssetAction, restoreAssetDetailsAction, saveAssetDetailsAction, updateAssetAction } = await import('../asset-actions');

const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
const OTHER_TENANT = '00000000-0000-4000-8000-0000000000f2';
const ASSET = '00000000-0000-4000-8000-0000000000a1';
const registry = await import('@/modules/registry');
const SLUG = registry.modules[0]!.tenant;
const FILE = 'mynd.jpg';
const PATH = `${TENANT_ID}/${ASSET}/${FILE}`;
const THUMB = `${TENANT_ID}/${ASSET}/thumb/480.webp`;
const SIGNED = 'http://127.0.0.1:54321/storage/v1/object/sign/media-private/x?token=t';

const jpeg = new Uint8Array(await sharp({ create: { width: 40, height: 30, channels: 3, background: '#c87828' } }).jpeg().toBuffer());
const png = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).png().toBuffer());
const blobOf = (bytes: Uint8Array) => new Blob([Uint8Array.from(bytes)]);
// A PNG one row past the thumbnail's pixel cap (100 megapixels): small to store, never decoded.
const overCap = new Uint8Array(
  await sharp({ create: { width: 10_000, height: 10_001, channels: 3, background: '#000' } }).png({ compressionLevel: 9 }).toBuffer(),
);
// A JPEG whose header is whole and whose pixels are cut off: registered, but no thumbnail.
const wholeJpeg = new Uint8Array(await sharp({ create: { width: 800, height: 600, channels: 3, background: '#c87828' } }).jpeg().toBuffer());
const truncated = wholeJpeg.slice(0, Math.floor(wholeJpeg.byteLength / 3));

const row = (o: Record<string, unknown> = {}) => ({
  id: ASSET,
  tenant_id: TENANT_ID,
  original_path: PATH,
  thumb_path: null,
  default_alt: 'Brauð',
  focal_x: 0.5,
  focal_y: 0.25,
  ...o,
});

/** The thumbnail's upload: its path, body and options. */
const thumbnailUpload = () => state.storage.find((c) => c.method === 'upload');

beforeEach(() => {
  state.user = { id: 'u1' };
  state.calls = [];
  counted.length = 0;
  state.queries = [];
  state.storage = [];
  state.lists = {};
  state.signedMany = { data: [], error: null };
  state.tables = {
    my_tenants: { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'active' } },
    asset_list: { data: row() },
  };
  state.rpc = { register_upload: { data: ASSET }, update_asset: {}, set_asset_thumbnail: {} };
  state.object = { data: blobOf(jpeg), error: null };
  state.upload = { error: null };
  state.signed = { data: { signedUrl: SIGNED }, error: null };
});

describe('registerAssetAction', () => {
  it('reads the uploaded object with the editor session and registers the metadata derived from its bytes', async () => {
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: true, assetId: ASSET, defaultAlt: null, scanned: false });
    expect(state.queries[0]).toEqual({ table: 'my_tenants', columns: 'id, slug, name, status', filters: [['slug', SLUG]] });
    expect(state.storage[0]).toEqual({ bucket: 'media-private', method: 'download', args: [PATH] });
    expect(state.calls[0]).toEqual(
      {
        name: 'register_upload',
        args: {
          p_asset_id: ASSET,
          p_tenant_id: TENANT_ID,
          p_original_path: PATH,
          p_filename: FILE,
          p_mime: 'image/jpeg',
          p_bytes: jpeg.byteLength,
          p_width: 40,
          p_height: 30,
          p_sha256: createHash('sha256').update(jpeg).digest('hex'),
          p_display_name: null,
          p_default_alt: null,
          p_pages: null,
          p_has_text: null,
        },
      },
    );
  });

  it('then makes the thumbnail from the same bytes, stores it in the file\'s folder and records it', async () => {
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: true, assetId: ASSET, defaultAlt: null, scanned: false });
    // One download only: the thumbnail is made from the bytes already read.
    expect(state.storage.map((c) => c.method)).toEqual(['download', 'upload']);
    const upload = thumbnailUpload()!;
    expect(upload.bucket).toBe('media-private');
    expect(upload.args[0]).toBe(THUMB);
    expect(upload.args[2]).toEqual({ contentType: 'image/webp', upsert: false });
    expect(await sharp(upload.args[1] as Uint8Array).metadata()).toMatchObject({ format: 'webp', width: 40, height: 30 });
    expect(state.calls.map((c) => c.name)).toEqual(['register_upload', 'set_asset_thumbnail']);
    expect(state.calls[1]!.args).toEqual({ p_asset_id: ASSET, p_thumb_path: THUMB });
  });

  it('registers the file without a thumbnail when none can be made or stored', async () => {
    const png = `${TENANT_ID}/${ASSET}/mynd.png`;
    // Over the pixel cap: nothing is decoded or uploaded.
    state.object = { data: blobOf(overCap), error: null };
    await expect(registerAssetAction(SLUG, ASSET, png, 'mynd.png')).resolves.toEqual({ ok: true, assetId: ASSET, defaultAlt: null, scanned: false });
    expect(state.storage.map((c) => c.method)).toEqual(['download']);
    expect(state.calls.map((c) => c.name)).toEqual(['register_upload']);

    // A corrupt file whose header passed.
    state.storage = [];
    state.calls = [];
    state.object = { data: blobOf(truncated), error: null };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: true, assetId: ASSET, defaultAlt: null, scanned: false });
    expect(state.storage.map((c) => c.method)).toEqual(['download']);
    expect(state.calls.map((c) => c.name)).toEqual(['register_upload']);

    // The upload fails, and no object is there to record (set_asset_thumbnail says not_found).
    state.object = { data: blobOf(jpeg), error: null };
    state.upload = { error: { message: 'Internal Server Error' } };
    state.rpc.set_asset_thumbnail = { error: { code: 'P0001', message: 'not_found' } };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: true, assetId: ASSET, defaultAlt: null, scanned: false });

    // Stored, but the database refuses to record it.
    state.upload = { error: null };
    state.rpc.set_asset_thumbnail = { error: { code: 'P0001', message: 'forbidden' } };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: true, assetId: ASSET, defaultAlt: null, scanned: false });

    // Even a throwing upload leaves the registration standing, with the database ready to record.
    state.storage = [];
    state.calls = [];
    state.upload = new Error('fetch failed');
    state.rpc.set_asset_thumbnail = {};
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: true, assetId: ASSET, defaultAlt: null, scanned: false });
    expect(state.storage.map((c) => c.method)).toEqual(['download', 'upload']);
    expect(state.calls.map((c) => c.name)).toEqual(['register_upload']);
  });

  it('makes no thumbnail when the registration fails', async () => {
    state.rpc.register_upload = { error: { code: 'P0001', message: 'forbidden' } };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.storage.map((c) => c.method)).toEqual(['download']);
    expect(state.calls.map((c) => c.name)).toEqual(['register_upload']);
  });

  it('rejects an object whose real type is not JPEG, PNG or WebP, or not the type its name says', async () => {
    state.object = { data: new Blob([new TextEncoder().encode('%PDF-1.4\n%%EOF\n')]), error: null };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'type' });
    state.object = { data: blobOf(png), error: null };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'type' });
    expect(state.calls).toEqual([]);
  });

  it('counts a refused file by its reason alone, and one the database refuses as other; not a file that is in, one that could not be read, nor a service that failed (SV-10)', async () => {
    await registerAssetAction(SLUG, ASSET, PATH, FILE);
    state.object = { data: null, error: { message: 'gone' } };
    await registerAssetAction(SLUG, ASSET, PATH, FILE);
    expect(counted).toEqual([]);
    state.object = { data: blobOf(png), error: null };
    await registerAssetAction(SLUG, ASSET, PATH, FILE);
    state.object = { data: new Blob([]), error: null };
    await registerAssetAction(SLUG, ASSET, PATH, FILE);
    state.object = { data: blobOf(jpeg), error: null };
    state.rpc.register_upload = { error: { code: 'P0001', message: 'forbidden' } };
    await registerAssetAction(SLUG, ASSET, PATH, FILE);
    state.rpc.register_upload = { error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 };
    await registerAssetAction(SLUG, ASSET, PATH, FILE);
    // A failed service refused nothing: a statement cancelled, and a database that was not reached.
    state.rpc.register_upload = { error: { code: '57014', message: 'canceling statement due to statement timeout' }, status: 500 };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.register_upload = { error: { code: '', message: 'TypeError: fetch failed' }, status: 0 };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'error' });
    expect(counted).toEqual([['upload_rejected', 'type'], ['upload_rejected', 'size'], ['upload_rejected', 'other']]);
  });

  it('accepts a PNG named .png', async () => {
    state.object = { data: blobOf(png), error: null };
    const path = `${TENANT_ID}/${ASSET}/mynd.png`;
    await expect(registerAssetAction(SLUG, ASSET, path, 'mynd.png')).resolves.toEqual({ ok: true, assetId: ASSET, defaultAlt: null, scanned: false });
    expect(state.calls[0]?.args).toMatchObject({ p_mime: 'image/png', p_width: 8, p_height: 8 });
  });

  it('rejects an object over 20 MB without registering it', async () => {
    state.object = { data: new Blob([new Uint8Array(20971521)]), error: null };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'size' });
    expect(state.calls).toEqual([]);
  });

  it.each([
    ['a non-canonical asset id', SLUG, ASSET.toUpperCase(), `${TENANT_ID}/${ASSET.toUpperCase()}/${FILE}`, FILE],
    ['an asset id that is no UUID', SLUG, 'x', `${TENANT_ID}/x/${FILE}`, FILE],
    ['a path in another tenant', SLUG, ASSET, `${OTHER_TENANT}/${ASSET}/${FILE}`, FILE],
    ['a path of another asset', SLUG, ASSET, `${TENANT_ID}/${OTHER_TENANT}/${FILE}`, FILE],
    ['a path with another filename', SLUG, ASSET, `${TENANT_ID}/${ASSET}/annad.jpg`, FILE],
    ['a filename with a folder', SLUG, ASSET, `${TENANT_ID}/${ASSET}/a/b.jpg`, 'a/b.jpg'],
    ['a filename with ..', SLUG, ASSET, `${TENANT_ID}/${ASSET}/../x.jpg`, '../x.jpg'],
    ['a filename that is not a safe name', SLUG, ASSET, `${TENANT_ID}/${ASSET}/Mynd 1.jpg`, 'Mynd 1.jpg'],
    ['a filename of another type', SLUG, ASSET, `${TENANT_ID}/${ASSET}/mynd.gif`, 'mynd.gif'],
    ['a malformed tenant slug', 'Not a slug', ASSET, PATH, FILE],
  ])('rejects %s before reading anything', async (_name, slug, assetId, path, filename) => {
    await expect(registerAssetAction(slug, assetId, path, filename)).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(state.storage).toEqual([]);
    expect(state.calls).toEqual([]);
  });

  it('rejects arguments that are not strings', async () => {
    await expect(registerAssetAction({} as unknown as string, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(registerAssetAction(SLUG, ASSET, 7 as unknown as string, FILE)).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(registerAssetAction(SLUG, ASSET, PATH, null as unknown as string)).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(state.storage).toEqual([]);
  });

  it('rejects a tenant the editor is not a member of, and a suspended one, before reading the object', async () => {
    state.tables.my_tenants = { data: null };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'invalid' });
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'suspended' } };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(state.storage).toEqual([]);
    expect(state.calls).toEqual([]);
  });

  it('answers auth without a session', async () => {
    state.user = null;
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'auth' });
    expect(state.storage).toEqual([]);
  });

  it('answers the generic error when the object cannot be read or the database refuses, never the raw message', async () => {
    state.object = { data: null, error: { message: 'Object not found' } };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'error' });
    state.object = { data: blobOf(jpeg), error: null };
    state.rpc.register_upload = { error: { code: 'P0001', message: 'forbidden' } };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'error' });
    // Decision 39.3: the tenant suspended between the action's check and the call.
    state.rpc.register_upload = { error: { code: 'P0001', message: 'tenant_inactive' } };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.register_upload = { error: { code: '23505', message: 'duplicate key value violates unique constraint "assets_pkey"' } };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.register_upload = { error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'auth' });
  });

  it('answers the generic error when my_tenants fails', async () => {
    state.tables.my_tenants = { error: { code: '42501', message: 'permission denied for view my_tenants' } };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: false, code: 'error' });
  });
});

const signedAt = (path: string): Signed => ({ data: { signedUrl: `http://127.0.0.1:54321/storage/v1/object/sign/media-private/${path}?token=t` }, error: null });
const NOT_SIGNED: Signed = { data: null, error: { message: 'Object not found' } };

describe('assetPreviewAction', () => {
  it("signs a 600-second URL for the file's thumbnail, the tenant taken from the asset row, and never reads the original", async () => {
    state.tables.asset_list = { data: row({ thumb_path: THUMB }) };
    state.signed = signedAt;
    await expect(assetPreviewAction(ASSET)).resolves.toEqual({
      ok: true,
      url: signedAt(THUMB).data!.signedUrl,
      thumbnail: true,
      defaultAlt: 'Brauð',
      focalX: 0.5,
      focalY: 0.25,
    });
    expect(state.queries.map((q) => [q.table, q.filters])).toEqual([
      ['asset_list', [['id', ASSET]]],
      ['my_tenants', [['id', TENANT_ID]]],
    ]);
    expect(state.queries[0]!.columns).toContain('thumb_path');
    expect(state.storage).toEqual([{ bucket: 'media-private', method: 'createSignedUrl', args: [THUMB, 600] }]);
    expect(state.calls).toEqual([]);
  });

  it('makes the thumbnail of an older file on first view, records it and signs it', async () => {
    state.signed = signedAt;
    await expect(assetPreviewAction(ASSET)).resolves.toMatchObject({ ok: true, url: signedAt(THUMB).data!.signedUrl, thumbnail: true });
    expect(state.storage.map((c) => [c.method, c.args[0]])).toEqual([
      ['download', PATH],
      ['upload', THUMB],
      ['createSignedUrl', THUMB],
    ]);
    expect(state.calls).toEqual([{ name: 'set_asset_thumbnail', args: { p_asset_id: ASSET, p_thumb_path: THUMB } }]);
  });

  it('signs the original when no thumbnail can be made, stored, recorded or signed', async () => {
    state.signed = signedAt;
    const original = { ok: true, url: signedAt(PATH).data!.signedUrl, thumbnail: false, defaultAlt: 'Brauð', focalX: 0.5, focalY: 0.25 };
    const cases: [string, () => void][] = [
      ['over the pixel cap', () => (state.object = { data: blobOf(overCap), error: null })],
      ['corrupt', () => (state.object = { data: blobOf(truncated), error: null })],
      ['the original unreadable', () => (state.object = { data: null, error: { message: 'Object not found' } })],
      ['not recorded', () => (state.rpc.set_asset_thumbnail = { error: { code: 'P0001', message: 'forbidden' } })],
      ['the upload throws', () => (state.upload = new Error('fetch failed'))],
      ['recorded but its object gone', () => (state.tables.asset_list = { data: row({ thumb_path: THUMB }) })],
    ];
    for (const [name, arrange] of cases) {
      state.object = { data: blobOf(jpeg), error: null };
      state.upload = { error: null };
      state.rpc.set_asset_thumbnail = {};
      state.tables.asset_list = { data: row() };
      state.signed = (path) => (path === THUMB && name === 'recorded but its object gone' ? NOT_SIGNED : signedAt(path));
      arrange();
      await expect(assetPreviewAction(ASSET), name).resolves.toEqual(original);
    }
  });

  it('signs nothing for an asset the editor cannot see, a suspended tenant or a malformed id', async () => {
    state.tables.asset_list = { data: null };
    await expect(assetPreviewAction(ASSET)).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.asset_list = { data: row({ default_alt: null, focal_x: null, focal_y: null }) };
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'suspended' } };
    await expect(assetPreviewAction(ASSET)).resolves.toEqual({ ok: false, code: 'error' });
    await expect(assetPreviewAction('x')).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(assetPreviewAction(7 as unknown as string)).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(state.storage).toEqual([]);
    expect(state.calls).toEqual([]);
  });

  it('answers auth without a session, and the generic error when nothing can be signed', async () => {
    state.user = null;
    await expect(assetPreviewAction(ASSET)).resolves.toEqual({ ok: false, code: 'auth' });
    expect(state.storage).toEqual([]);
    state.user = { id: 'u1' };
    state.signed = NOT_SIGNED;
    await expect(assetPreviewAction(ASSET)).resolves.toEqual({ ok: false, code: 'error' });
  });
});

describe('ensureThumbnailAction', () => {
  it('signs an existing thumbnail without reading the original', async () => {
    state.tables.asset_list = { data: row({ thumb_path: THUMB }) };
    state.signed = signedAt;
    await expect(ensureThumbnailAction(ASSET)).resolves.toEqual({ ok: true, url: signedAt(THUMB).data!.signedUrl });
    expect(state.storage).toEqual([{ bucket: 'media-private', method: 'createSignedUrl', args: [THUMB, 600] }]);
    expect(state.calls).toEqual([]);
  });

  it('makes, stores, records and signs a missing one', async () => {
    state.signed = signedAt;
    await expect(ensureThumbnailAction(ASSET)).resolves.toEqual({ ok: true, url: signedAt(THUMB).data!.signedUrl });
    expect(state.storage.map((c) => [c.method, c.args[0]])).toEqual([
      ['download', PATH],
      ['upload', THUMB],
      ['createSignedUrl', THUMB],
    ]);
    expect(state.calls).toEqual([{ name: 'set_asset_thumbnail', args: { p_asset_id: ASSET, p_thumb_path: THUMB } }]);
  });

  it('records an object a failed earlier attempt left in place', async () => {
    // Editors cannot overwrite: the upload says the object exists, and recording it still works.
    state.upload = { error: { message: 'The resource already exists' } };
    state.signed = signedAt;
    await expect(ensureThumbnailAction(ASSET)).resolves.toEqual({ ok: true, url: signedAt(THUMB).data!.signedUrl });
    expect(state.calls).toEqual([{ name: 'set_asset_thumbnail', args: { p_asset_id: ASSET, p_thumb_path: THUMB } }]);
  });

  it('answers the generic error, and never signs the original, when none can be made or recorded', async () => {
    state.object = { data: blobOf(overCap), error: null };
    await expect(ensureThumbnailAction(ASSET)).resolves.toEqual({ ok: false, code: 'error' });
    state.object = { data: blobOf(jpeg), error: null };
    state.rpc.set_asset_thumbnail = { error: { code: 'P0001', message: 'not_found' } };
    await expect(ensureThumbnailAction(ASSET)).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.set_asset_thumbnail = { error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 };
    await expect(ensureThumbnailAction(ASSET)).resolves.toEqual({ ok: false, code: 'auth' });
    expect(state.storage.filter((c) => c.method === 'createSignedUrl')).toEqual([]);
  });

  it('checks the session, the id, the asset and its tenant before reading anything', async () => {
    await expect(ensureThumbnailAction('x')).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(ensureThumbnailAction(ASSET.toUpperCase())).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(ensureThumbnailAction(null as unknown as string)).resolves.toEqual({ ok: false, code: 'invalid' });
    state.user = null;
    await expect(ensureThumbnailAction(ASSET)).resolves.toEqual({ ok: false, code: 'auth' });
    state.user = { id: 'u1' };
    state.tables.asset_list = { data: null };
    await expect(ensureThumbnailAction(ASSET)).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.asset_list = { data: row() };
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'suspended' } };
    await expect(ensureThumbnailAction(ASSET)).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.asset_list = { error: { code: '42501', message: 'permission denied' } };
    await expect(ensureThumbnailAction(ASSET)).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.storage).toEqual([]);
    expect(state.calls).toEqual([]);
  });
});

describe('updateAssetAction', () => {
  // The stored row (beforeEach): focal 0.5, 0.25 and default alt "Brauð".
  it('sets the focal point through update_asset, keeping the stored default alt text', async () => {
    await expect(updateAssetAction(ASSET, { focal: { x: 0.1, y: 0.9 } })).resolves.toEqual({ ok: true });
    expect(state.calls).toEqual([{ name: 'update_asset', args: { p_asset_id: ASSET, p_focal_x: 0.1, p_focal_y: 0.9, p_default_alt: 'Brauð' } }]);
  });

  it('sets the default alt text, keeping the stored focal point', async () => {
    await expect(updateAssetAction(ASSET, { defaultAlt: 'Brauð á borði' })).resolves.toEqual({ ok: true });
    expect(state.calls).toEqual([{ name: 'update_asset', args: { p_asset_id: ASSET, p_focal_x: 0.5, p_focal_y: 0.25, p_default_alt: 'Brauð á borði' } }]);
  });

  it('removes the focal point and clears the default alt text with nulls, and sets both at once', async () => {
    await expect(updateAssetAction(ASSET, { focal: null })).resolves.toEqual({ ok: true });
    await expect(updateAssetAction(ASSET, { defaultAlt: null })).resolves.toEqual({ ok: true });
    await expect(updateAssetAction(ASSET, { focal: { x: 0, y: 1 }, defaultAlt: 'x' })).resolves.toEqual({ ok: true });
    expect(state.calls.map((c) => c.args)).toEqual([
      { p_asset_id: ASSET, p_focal_x: null, p_focal_y: null, p_default_alt: 'Brauð' },
      { p_asset_id: ASSET, p_focal_x: 0.5, p_focal_y: 0.25, p_default_alt: null },
      { p_asset_id: ASSET, p_focal_x: 0, p_focal_y: 1, p_default_alt: 'x' },
    ]);
  });

  it('keeps a stored asset without a focal point without one', async () => {
    state.tables.asset_list = { data: row({ default_alt: null, focal_x: null, focal_y: null }) };
    await expect(updateAssetAction(ASSET, { defaultAlt: 'Brauð' })).resolves.toEqual({ ok: true });
    expect(state.calls[0]?.args).toEqual({ p_asset_id: ASSET, p_focal_x: null, p_focal_y: null, p_default_alt: 'Brauð' });
  });

  it('rejects out-of-range, malformed or empty changes without reading or calling the database', async () => {
    for (const args of [
      ['x', { focal: { x: 0.5, y: 0.5 } }],
      [ASSET, { focal: { x: -0.1, y: 0.5 } }],
      [ASSET, { focal: { x: 0.5, y: 1.1 } }],
      [ASSET, { focal: { x: Number.NaN, y: 0.5 } }],
      [ASSET, { focal: { x: 0.5 } }],
      [ASSET, { focal: { x: '0.5', y: 0.5 } }],
      [ASSET, { focal: { x: 0.5, y: 0.5, z: 1 } }],
      [ASSET, { defaultAlt: 'x'.repeat(1001) }],
      [ASSET, { defaultAlt: 1 }],
      [ASSET, {}],
      [ASSET, { focal: undefined }],
      [ASSET, { other: 1 }],
      [ASSET, null],
      [ASSET, 0.5, 0.5, null],
    ] as const) {
      await expect(updateAssetAction(...(args as unknown as Parameters<typeof updateAssetAction>))).resolves.toEqual({ ok: false, code: 'invalid' });
    }
    expect(state.calls).toEqual([]);
    expect(state.queries).toEqual([]);
  });

  it('refuses an asset it cannot see or of a suspended tenant, and maps database errors to the generic error', async () => {
    state.tables.asset_list = { data: null };
    await expect(updateAssetAction(ASSET, { focal: null })).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.asset_list = { data: row({ default_alt: null, focal_x: null, focal_y: null }) };
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'suspended' } };
    await expect(updateAssetAction(ASSET, { focal: { x: 0.5, y: 0.5 } })).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.calls).toEqual([]);
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'active' } };
    state.rpc.update_asset = { error: { code: 'P0001', message: 'not_found' } };
    await expect(updateAssetAction(ASSET, { focal: { x: 0.5, y: 0.5 } })).resolves.toEqual({ ok: false, code: 'error' });
    // Decision 39.3: the tenant suspended between the action's check and the call.
    state.rpc.update_asset = { error: { code: 'P0001', message: 'tenant_inactive' } };
    await expect(updateAssetAction(ASSET, { focal: { x: 0.5, y: 0.5 } })).resolves.toEqual({ ok: false, code: 'error' });
  });

  it('answers auth without a session or with an expired one', async () => {
    state.user = null;
    await expect(updateAssetAction(ASSET, { focal: null })).resolves.toEqual({ ok: false, code: 'auth' });
    state.user = { id: 'u1' };
    state.rpc.update_asset = { error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 };
    await expect(updateAssetAction(ASSET, { focal: null })).resolves.toEqual({ ok: false, code: 'auth' });
  });
});

describe('saveAssetDetailsAction (stage 6)', () => {
  it('writes only the details changed, through save_asset_detail_fields, with nothing read first', async () => {
    state.rpc.save_asset_detail_fields = { data: 8 };
    await expect(saveAssetDetailsAction(ASSET, { caption: '  Nýbakað ' })).resolves.toEqual({ ok: true, version: 8, saved: { caption: 'Nýbakað' } });
    await expect(saveAssetDetailsAction(ASSET, { focal: null, credit: '' })).resolves.toEqual({ ok: true, version: 8, saved: { focal: null, credit: null } });
    expect(state.calls).toEqual([
      { name: 'save_asset_detail_fields', args: { p_asset_id: ASSET, p_fields: ['caption'], p_focal_x: null, p_focal_y: null, p_default_alt: null, p_caption: 'Nýbakað', p_credit: null } },
      { name: 'save_asset_detail_fields', args: { p_asset_id: ASSET, p_fields: ['focal', 'credit'], p_focal_x: null, p_focal_y: null, p_default_alt: null, p_caption: null, p_credit: null } },
    ]);
    // No read of the file before the write: a detail not named keeps the row's own value.
    expect(state.queries).toEqual([]);
    state.rpc.save_asset_detail_fields = { data: null };
    await expect(saveAssetDetailsAction(ASSET, { caption: 'Nýbakað' })).resolves.toEqual({ ok: true, version: null, saved: { caption: 'Nýbakað' } });
  });

  it('refuses a change that names nothing, an unknown key, a value past its limit or out of range, and a malformed id, calling nothing', async () => {
    for (const args of [['x', { caption: 'a' }], [ASSET, {}], [ASSET, { title: 'a' }], [ASSET, { caption: 'x'.repeat(1001) }], [ASSET, { focal: { x: 2, y: 0 } }], [ASSET, null]] as const) {
      await expect(saveAssetDetailsAction(...(args as unknown as Parameters<typeof saveAssetDetailsAction>))).resolves.toEqual({ ok: false, code: 'invalid' });
    }
    expect(state.calls).toEqual([]);
  });

  it('maps refusals to the generic error and a lost session to auth', async () => {
    for (const message of ['not_found', 'tenant_inactive', 'no_fields', 'unknown_field']) {
      state.rpc.save_asset_detail_fields = { error: { code: 'P0001', message } };
      await expect(saveAssetDetailsAction(ASSET, { caption: 'a' })).resolves.toEqual({ ok: false, code: 'error' });
    }
    state.rpc.save_asset_detail_fields = { error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 };
    await expect(saveAssetDetailsAction(ASSET, { caption: 'a' })).resolves.toEqual({ ok: false, code: 'auth' });
    state.user = null;
    await expect(saveAssetDetailsAction(ASSET, { caption: 'a' })).resolves.toEqual({ ok: false, code: 'auth' });
  });
});

describe('restoreAssetDetailsAction (stage 6)', () => {
  const values = { focal: { x: 0.25, y: 0.75 }, defaultAlt: ' Brauð ', caption: null, credit: 'Þóra' };

  it('sends the five values exactly as the panel holds them, guarded by the version', async () => {
    state.rpc.restore_asset_details = { data: 9 };
    await expect(restoreAssetDetailsAction(ASSET, 8, values)).resolves.toEqual({ ok: true, version: 9 });
    expect(state.calls).toEqual([
      { name: 'restore_asset_details', args: { p_asset_id: ASSET, p_expected_version: 8, p_focal_x: 0.25, p_focal_y: 0.75, p_default_alt: ' Brauð ', p_caption: null, p_credit: 'Þóra' } },
    ]);
  });

  it('answers a conflict as such, anything else as the generic error, and refuses malformed arguments', async () => {
    state.rpc.restore_asset_details = { error: { code: 'P0001', message: 'version_conflict' } };
    await expect(restoreAssetDetailsAction(ASSET, 8, values)).resolves.toEqual({ ok: false, code: 'version_conflict' });
    state.rpc.restore_asset_details = { error: { code: 'P0001', message: 'feature_off' } };
    await expect(restoreAssetDetailsAction(ASSET, 8, values)).resolves.toEqual({ ok: false, code: 'error' });
    state.calls = [];
    for (const args of [[ASSET, 0, values], [ASSET, 8, { ...values, credit: undefined }], [ASSET, 8, { ...values, caption: 'x'.repeat(1001) }], ['x', 8, values]] as const) {
      await expect(restoreAssetDetailsAction(...(args as unknown as Parameters<typeof restoreAssetDetailsAction>))).resolves.toEqual({ ok: false, code: 'invalid' });
    }
    expect(state.calls).toEqual([]);
  });
});

describe('pickerFilesAction', () => {
  // Media library L6 (docs-1.0:docs/plans/media-library.md section 6.3): the library in pick mode.
  const listed = (o: Record<string, unknown> = {}) => ({
    id: ASSET,
    filename: 'braud.jpg',
    mime: 'image/jpeg',
    kind: 'image',
    width: 40,
    height: 30,
    bytes: 1234,
    created_at: '2026-11-01T12:00:00Z',
    default_alt: 'Brauð',
    thumb_path: THUMB,
    ...o,
  });
  const OTHER = '00000000-0000-4000-8000-0000000000a2';
  const listing = () => state.queries.find((q) => q.table === 'asset_list');

  it("lists the tenant's images in the library, newest first, a search escaped, with their thumbnails signed in one call", async () => {
    state.lists.asset_list = { data: [listed(), listed({ id: OTHER, filename: 'kaka.png', default_alt: null, thumb_path: null })] };
    state.signedMany = { data: [{ path: THUMB, signedUrl: SIGNED, error: null }], error: null };
    await expect(pickerFilesAction(SLUG, '  50%_brauð ', 1)).resolves.toEqual({
      ok: true,
      hasMore: false,
      files: [
        { id: ASSET, filename: 'braud.jpg', defaultAlt: 'Brauð', width: 40, height: 30, bytes: 1234, thumbUrl: SIGNED },
        { id: OTHER, filename: 'kaka.png', defaultAlt: null, width: 40, height: 30, bytes: 1234, thumbUrl: null },
      ],
      // This fake answers no count: a tab whose count cannot be read shows none.
      counts: { all: null, unused: null, 'missing-alt': null },
    });
    // The tabs' head counts (Phase C, M2): under the same search, of the same kind, one per tab.
    const counts = state.queries.filter((q) => q.table === 'asset_list' && q.columns === 'id');
    expect(counts.map((q) => q.filters)).toEqual(
      [[], [['is:in_use', false]], [['is:missing_alt', true]]].map((tab) => [
        ['tenant_id', TENANT_ID],
        ['kind', 'image'],
        ['neq:mime', 'image/svg+xml'],
        ['is:archived_at', null],
        ['ilike:search_text', '%50\\%\\_brauð%'],
        ...tab,
      ]),
    );
    expect(listing()!.filters).toEqual([
      ['tenant_id', TENANT_ID],
      ['kind', 'image'],
      ['neq:mime', 'image/svg+xml'],
      ['is:archived_at', null],
      ['ilike:search_text', '%50\\%\\_brauð%'],
      ['order:created_at', { ascending: false }],
      ['order:id', { ascending: true }],
      ['range', [0, 60]],
    ]);
    expect(state.storage).toEqual([{ bucket: 'media-private', method: 'createSignedUrls', args: [[THUMB], 600] }]);
  });

  it("lists a tab's files: the unused, or the images without alt text; no other filter", async () => {
    await pickerFilesAction(SLUG, '', 1, 'image', 'unused');
    expect(listing()!.filters).toContainEqual(['is:in_use', false]);
    state.queries.length = 0;
    await pickerFilesAction(SLUG, '', 1, 'image', 'missing-alt');
    expect(listing()!.filters).toContainEqual(['is:missing_alt', true]);
    await expect(pickerFilesAction(SLUG, '', 1, 'image', 'documents' as never)).resolves.toEqual({ ok: false, code: 'invalid' });
  });

  it('lists SVGs only where a field of the module takes them, and only for a place that does (decision 122.7)', async () => {
    for (const kind of ['image-svg', 'svg'] as const) await expect(pickerFilesAction(SLUG, '', 1, kind)).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(listing()).toBeUndefined();
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: 'demo', name: 'T', status: 'active' } };
    await pickerFilesAction('demo', '', 1, 'image-svg');
    expect(listing()!.filters.slice(0, 3)).toEqual([['tenant_id', TENANT_ID], ['kind', 'image'], ['is:archived_at', null]]);
    state.queries.length = 0;
    await pickerFilesAction('demo', '', 1, 'svg');
    expect(listing()!.filters.slice(0, 3)).toEqual([['tenant_id', TENANT_ID], ['mime', 'image/svg+xml'], ['is:archived_at', null]]);
  });

  it('reads every page up to the one asked for, one row more to know whether there are more', async () => {
    state.lists.asset_list = { data: Array.from({ length: 121 }, (_, i) => listed({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, thumb_path: null })) };
    const result = await pickerFilesAction(SLUG, '', 2);
    expect(result).toMatchObject({ ok: true, hasMore: true });
    expect(result.ok && result.files).toHaveLength(120);
    expect(listing()!.filters).toContainEqual(['range', [0, 120]]);
    expect(listing()!.filters.some(([c]) => c.startsWith('ilike:'))).toBe(false);
  });

  it('rejects a page out of range, a search past its limit and arguments that are not what they should be, before reading anything', async () => {
    for (const args of [
      [SLUG, '', 0],
      [SLUG, '', 1.5],
      [SLUG, '', 1000],
      [SLUG, 'x'.repeat(201), 1],
      [SLUG, null, 1],
      [{}, '', 1],
    ] as const) {
      await expect(pickerFilesAction(...(args as unknown as [string, string, number]))).resolves.toEqual({ ok: false, code: 'invalid' });
    }
    expect(state.queries).toEqual([]);
  });

  it('lists nothing for a tenant the editor is not a member of, or a suspended one', async () => {
    state.tables.my_tenants = { data: null };
    await expect(pickerFilesAction(SLUG, '', 1)).resolves.toEqual({ ok: false, code: 'invalid' });
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'suspended' } };
    await expect(pickerFilesAction(SLUG, '', 1)).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(listing()).toBeUndefined();
  });

  it('answers auth without a session, and the generic error when the database refuses, never an empty list', async () => {
    state.user = null;
    await expect(pickerFilesAction(SLUG, '', 1)).resolves.toEqual({ ok: false, code: 'auth' });
    state.user = { id: 'u1' };
    state.lists.asset_list = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };
    await expect(pickerFilesAction(SLUG, '', 1)).resolves.toEqual({ ok: false, code: 'error' });
  });

  it('lists a file whose thumbnail cannot be signed without one, for the browser to ask for', async () => {
    state.lists.asset_list = { data: [listed()] };
    state.signedMany = { data: null, error: { message: 'boom' } };
    const result = await pickerFilesAction(SLUG, '', 1);
    expect(result.ok && result.files[0]!.thumbUrl).toBeNull();
  });
});

describe('what an upload brings with it (Phase V, increment 7)', () => {
  const args = () => state.calls.find((c) => c.name === 'register_upload')!.args;

  it("registers the file's own name beside the one its path has, cleaned", async () => {
    await registerAssetAction(SLUG, ASSET, PATH, FILE, '  Þórunn\u202e á\nfundi.jpg ');
    expect(args()).toMatchObject({ p_filename: FILE, p_display_name: 'Þórunn á fundi.jpg' });
  });

  it('registers and answers the alt text the picture carries', async () => {
    const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpCore="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/"><Iptc4xmpCore:AltTextAccessibility><rdf:Alt><rdf:li xml:lang="x-default">Brauð á borði</rdf:li></rdf:Alt></Iptc4xmpCore:AltTextAccessibility></rdf:Description></rdf:RDF></x:xmpmeta>`;
    state.object = { data: blobOf(await sharp(jpeg).withXmp(xmp).jpeg().toBuffer()), error: null };
    await expect(registerAssetAction(SLUG, ASSET, PATH, FILE)).resolves.toEqual({ ok: true, assetId: ASSET, defaultAlt: 'Brauð á borði', scanned: false });
    expect(args()).toMatchObject({ p_default_alt: 'Brauð á borði', p_pages: null, p_has_text: null });
  });

  it('renames a file under the editor session, an empty name included, and never answers the raw error', async () => {
    state.rpc.rename_asset = { data: 'Rúgbrauð' };
    await expect(renameAssetAction(ASSET, ' Rúgbrauð ')).resolves.toEqual({ ok: true, name: 'Rúgbrauð' });
    expect(state.calls).toEqual([{ name: 'rename_asset', args: { p_asset_id: ASSET, p_name: 'Rúgbrauð' } }]);
    await renameAssetAction(ASSET, '  ');
    expect(state.calls[1]!.args).toEqual({ p_asset_id: ASSET, p_name: null });
    state.rpc.rename_asset = { error: { code: 'P0001', message: 'not_found' } };
    await expect(renameAssetAction(ASSET, 'x')).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.rename_asset = { error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 };
    await expect(renameAssetAction(ASSET, 'x')).resolves.toEqual({ ok: false, code: 'auth' });
    await expect(renameAssetAction('not-an-id', 'x')).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(renameAssetAction(ASSET, 7 as unknown as string)).resolves.toEqual({ ok: false, code: 'invalid' });
    state.user = null;
    await expect(renameAssetAction(ASSET, 'x')).resolves.toEqual({ ok: false, code: 'auth' });
  });
});
