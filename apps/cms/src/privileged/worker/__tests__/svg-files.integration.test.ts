// SVG files against the local stack (decision 122.7; migration 20270106110000_svg_files), by the doors an editor has:
// a file is uploaded with the editor's own session and registered by the server's own code. One the reader refuses is
// gone from Storage at once; one it takes is published as a copy written anew, in a field that takes them alone; and
// what a member registers past the CMS is refused before the commit, since the worker reads the file itself.
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Bundle } from '@litljomi/cms-sdk';
import { editorClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { TENANT } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery, withTx } from '../../../../../../tests/integration/src/sql.ts';
import { registerOriginal } from '@/editor/server/register-original';
import type { MyTenant } from '@/lib/tenant';
import { publicSvg } from '../../../lib/svg';
import { discardRefused } from '../../refused/discard';
import { buildRelease } from '../build-release';
import { processRequestById } from '../process-request';

const GOOD = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Made for this test -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" class="a" data-name="LEYNDARMAL"><title>LEYNDARMAL</title>
  <path fill="white" d="M10 10h100v20h-100z"/></svg>`;
const HOSTILE = GOOD.replace('<path', '<script>alert(1)</script><path');

const tenantOf = (slug: 'demo' | 'labak'): MyTenant => ({ id: TENANT[slug], slug, name: slug, status: 'active' });
const TENANTS = { demo: tenantOf('demo'), labak: tenantOf('labak') };
const published: string[] = [];
let demo: SupabaseClient;
let labak: SupabaseClient;
let admin: SupabaseClient;

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  demo = await editorClient('editor_demo');
  labak = await editorClient('editor_labak');
  admin = createClient(env.apiUrl, env.secretKey, { auth: { persistSession: false } });
  await withTx('service', (w) => w.query('select * from api.worker_fail_stale_releases()'));
});
afterAll(async () => {
  for (const entryId of published) await processRequestById(await rpcAs<string>(demo, 'request_unpublish', { p_entry_id: entryId }));
  if (published.length > 0) await buildRelease(TENANT.demo);
  vi.unstubAllEnvs();
  await closeAll();
});

/** The editor's client as the app makes it: its functions and views are in `api`. */
const inApi = (client: SupabaseClient) => ({ storage: client.storage, rpc: (fn: string, args: object) => client.schema('api').rpc(fn, args), from: (view: string) => client.schema('api').from(view) }) as never;
const rpcAs = async <T>(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await client.schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return data as T;
};

/** Uploads a file as the browser does, without registering it. */
async function stored(client: SupabaseClient, tenantId: string, svg: string, filename = 'merki.svg', contentType = 'image/svg+xml') {
  const assetId = randomUUID();
  const path = `${tenantId}/${assetId}/${filename}`;
  const { error } = await client.storage.from('media-private').upload(path, new TextEncoder().encode(svg), { contentType });
  if (error) throw error;
  return { assetId, path, filename, name: 'Merkið.svg' };
}
/** Then as `registerAssetAction` does: read, judged and recorded, and removed when it is refused. */
const register = (client: SupabaseClient, tenant: MyTenant, file: Awaited<ReturnType<typeof stored>>) =>
  registerOriginal(inApi(client), tenant, file, async () => void (await discardRefused({ editor: inApi(client), admin: () => admin as never }, tenant, file.assetId, file.filename)));
const isStored = async (path: string) => (await ownerQuery(`select 1 from storage.objects where bucket_id = 'media-private' and name = $1`, [path])).length === 1;

/** As a member could, past the CMS: a row that says what it likes. */
const registerBareFile = (client: SupabaseClient, tenantId: string, file: Awaited<ReturnType<typeof stored>>, svg: string) =>
  rpcAs(client, 'register_asset', {
    p_asset_id: file.assetId, p_tenant_id: tenantId, p_original_path: file.path, p_filename: file.filename, p_mime: 'image/svg+xml',
    p_bytes: Buffer.byteLength(svg), p_width: 120, p_height: 40, p_sha256: createHash('sha256').update(svg).digest('hex'),
  });

async function publish(client: SupabaseClient, tenantId: string, type: string, data: Record<string, unknown>) {
  const entryId = await rpcAs<string>(client, 'create_entry', { p_tenant_id: tenantId, p_type: type, p_slug: `svg-${randomUUID().slice(0, 8)}` });
  const version = await rpcAs<number>(client, 'save_draft', { p_entry_id: entryId, p_expected_version: 1, p_data: data, p_schema_version: 1, p_title: null, p_sort_at: null });
  const requestId = await rpcAs<string>(client, 'request_publish', { p_entry_id: entryId, p_expected_draft_version: version });
  return { entryId, outcome: await processRequestById(requestId) };
}
const use = (id: string) => ({ _ref: id, _kind: 'asset', alt: 'Merki' });

describe('an SVG at the door', () => {
  it('one the reader takes is registered, with no thumbnail', async () => {
    const file = await stored(demo, TENANT.demo, GOOD);
    await expect(register(demo, TENANTS.demo, file)).resolves.toMatchObject({ ok: true });
    const [row] = await ownerQuery(`select mime, width, height, thumb_path, display_name from cms.assets where id = $1`, [file.assetId]);
    expect(row).toEqual({ mime: 'image/svg+xml', width: 120, height: 40, thumb_path: null, display_name: 'Merkið.svg' });
    expect(await isStored(file.path)).toBe(true);
  });

  it('one it refuses is gone at once, whatever it is called', async () => {
    for (const [name, type, code] of [['merki.svg', 'image/svg+xml', 'svg-content'], ['mynd.png', 'image/svg+xml', 'type'], ['mynd.jpg', 'image/jpeg', 'type']] as const) {
      const file = await stored(demo, TENANT.demo, HOSTILE, name, type);
      await expect(register(demo, TENANTS.demo, file)).resolves.toEqual({ ok: false, code });
      expect(await isStored(file.path)).toBe(false);
    }
  });

  it('a good one is gone too in a tenant whose fields take none', async () => {
    const file = await stored(labak, TENANT.labak, GOOD);
    await expect(register(labak, TENANTS.labak, file)).resolves.toEqual({ ok: false, code: 'type' });
    expect(await isStored(file.path)).toBe(false);
  });

  it('an editor can neither delete nor write over what they uploaded, so what was read is what is registered', async () => {
    const file = await stored(demo, TENANT.demo, GOOD);
    await demo.storage.from('media-private').remove([file.path]);
    const over = await demo.storage.from('media-private').upload(file.path, new TextEncoder().encode(HOSTILE), { contentType: 'image/svg+xml', upsert: true });
    expect(over.error).not.toBeNull();
    const kept = await admin.storage.from('media-private').download(file.path);
    expect(await kept.data!.text()).toBe(GOOD);
  });

  it('a file of the library is never removed, though its tenant takes none any more', async () => {
    const file = await stored(labak, TENANT.labak, GOOD);
    await registerBareFile(labak, TENANT.labak, file, GOOD);
    await expect(register(labak, TENANTS.labak, file)).resolves.toEqual({ ok: false, code: 'type' });
    expect(await isStored(file.path)).toBe(true);
  });

  it('its address says that it is to be saved, and is served as what it is', async () => {
    const file = await stored(demo, TENANT.demo, GOOD);
    const { previewUrl } = await import('@/editor/upload');
    const answer = await fetch((await previewUrl(inApi(demo), file.path))!);
    expect(answer.headers.get('content-type')).toBe('image/svg+xml');
    expect(answer.headers.get('content-disposition')).toContain('attachment');
  });
});

describe('an original’s address', () => {
  it('says that the file is to be saved by what Storage serves, whatever its name; a picture’s opens as before', async () => {
    const { previewUrl } = await import('@/editor/upload');
    const served = async (file: { path: string }) => {
      const answer = await fetch((await previewUrl(inApi(demo), file.path))!);
      await answer.arrayBuffer();
      return [answer.headers.get('content-type'), answer.headers.get('content-disposition')?.startsWith('attachment') ?? false];
    };
    expect(await served(await stored(demo, TENANT.demo, HOSTILE, 'mynd.png', 'image/svg+xml'))).toEqual(['image/svg+xml', true]);
    expect(await served(await stored(demo, TENANT.demo, 'JPEG', 'mynd.jpg', 'image/jpeg'))).toEqual(['image/jpeg', false]);
  });
});

describe('an SVG on the site', () => {
  it('is published as a copy written anew, in the shape every image has', async () => {
    const file = await stored(demo, TENANT.demo, GOOD);
    await register(demo, TENANTS.demo, file);
    const { entryId, outcome } = await publish(demo, TENANT.demo, 'partner', { title: 'Félagi', logo: use(file.assetId) });
    expect(outcome).toMatchObject({ status: 'committed' });
    published.push(entryId);
    const result = await buildRelease(TENANT.demo);
    expect(result.status, JSON.stringify(result)).toBe('delivered');
    const entry = (result.bundle as Bundle).entries['partner']!.find((e) => e.id === entryId)!;
    const logo = entry.data.logo as Record<string, unknown>;
    expect(logo).toEqual({ id: file.assetId, url: expect.stringMatching(/\/media-public\/demo\/[0-9a-f-]{36}\/merki\.svg$/), width: 120, height: 40, mime: 'image/svg+xml', alt: 'Merki', focal: null, caption: null, credit: null });

    const answer = await fetch(logo.url as string);
    expect(answer.headers.get('content-type')).toBe('image/svg+xml');
    const copy = await answer.text();
    expect(copy).toBe(new TextDecoder().decode(publicSvg(new TextEncoder().encode(GOOD))));
    expect(copy).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><path d="M10 10h100v20h-100z" fill="white"/></svg>');
  });

  it('is refused wherever a field doesn’t take one', async () => {
    const file = await stored(demo, TENANT.demo, GOOD);
    await register(demo, TENANTS.demo, file);
    const kind = { status: 'failed_validation', errors: { code: 'asset_kind', assetIds: [file.assetId] } };
    const event = { title: 'Viðburður', startDate: '2027-01-02' };
    const doc = { type: 'doc', content: [{ type: 'image', attrs: { asset: { _ref: file.assetId, _kind: 'asset' }, alt: 'Merki' } }] };
    expect((await publish(demo, TENANT.demo, 'event', { ...event, program: { gallery: [{ _key: 'a', value: use(file.assetId) }] } })).outcome).toMatchObject(kind);
    expect((await publish(demo, TENANT.demo, 'event', { ...event, description: doc })).outcome).toMatchObject(kind);
    expect((await publish(demo, TENANT.demo, 'event', { ...event, program: { videos: [{ _key: 'a', value: { url: 'https://vimeo.com/76979871', title: 'x', still: use(file.assetId) } }] } })).outcome).toMatchObject(kind);
  });

  it('one registered past the CMS is read by the worker and refused, the hostile and the one that lies', async () => {
    const hostile = await stored(demo, TENANT.demo, HOSTILE);
    await registerBareFile(demo, TENANT.demo, hostile, HOSTILE);
    expect((await publish(demo, TENANT.demo, 'partner', { title: 'Félagi', logo: use(hostile.assetId) })).outcome).toMatchObject({ status: 'failed_validation', errors: { code: 'asset_mismatch', assetIds: [hostile.assetId] } });
    const lies = await stored(demo, TENANT.demo, HOSTILE);
    await registerBareFile(demo, TENANT.demo, lies, GOOD);
    expect((await publish(demo, TENANT.demo, 'partner', { title: 'Félagi', logo: use(lies.assetId) })).outcome).toMatchObject({ status: 'failed_validation', errors: { code: 'asset_mismatch', assetIds: [lies.assetId] } });
  });
});

describe('a photo request', () => {
  it('the bucket for what is sent without an account takes no SVG', async () => {
    const { error } = await admin.storage.from('media-inbox').upload(`${TENANT.demo}/${randomUUID()}/${randomUUID()}`, new TextEncoder().encode(GOOD), { contentType: 'image/svg+xml' });
    expect(error?.message).toMatch(/mime type/i);
  });
});
