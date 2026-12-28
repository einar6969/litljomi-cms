// Stage 6's reads and the undo, against the local stack (decision 107; migrations
// 20261228100000_stage6_reads and 20261220170300_asset_undo; spec §4.6, §7.1, §7.4): what an editor
// reads of a change to a file's details and of a new order, through `api.asset_publication` and
// `api.type_order_publication` with the editor's own session, while the real worker builds, delivers
// and proves it to a site that renders whatever the tenant's pointer names. And the undo's guarantee:
// it applies only while the file is at the version the panel last made, so another editor's save in
// between makes it a conflict that changes nothing. As site-proofs.integration.test.ts: a tenant of its
// own per test, with a module registered for the run only. The clock's rules (five minutes) and each
// state's every case are the database suite's (140_stage6_reads).
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineModule, defineType, image, text, type ModuleManifest, type SiteEntry } from '@litljomi/cms-schema';
import { editorClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery } from '../../../../../../tests/integration/src/sql.ts';
import { afterSave, startChain } from '@/editor/media/undo-chain';
import { modules } from '@/modules/registry';
import { deliverTenant } from '../deliver';
import { processAndDeliver, sweep } from '../pipeline';
import { startBundleSite, type BundleSite } from './bundle-site';
import { TEST_JPEG, TEST_JPEG_METADATA } from './test-image';

const fast = { pollMs: 50, timeoutMs: 1_500 };
const SECRET = 'stage6-secret';

let editor: SupabaseClient;
let other: SupabaseClient;
const registered: ModuleManifest[] = [];
const tenants: string[] = [];
const sites: BundleSite[] = [];

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  editor = await editorClient('editor_demo');
  other = await editorClient('editor_labak');
});
afterEach(async () => {
  for (const id of tenants.splice(0)) {
    await ownerQuery(`delete from cms.feature_switches where tenant_id = $1`, [id]);
    // editor_labak keeps one tenant, as the browser suite's sign-in expects (it lands in it).
    await ownerQuery(`delete from cms.memberships where tenant_id = $1 and user_id = $2`, [id, PERSONAS.editor_labak.id]);
    await admin('admin_set_tenant_status', { p_tenant_id: id, p_status: 'suspended' });
  }
});
afterAll(async () => {
  for (const s of sites) await s.close();
  for (const m of registered) modules.splice(modules.indexOf(m), 1);
  vi.unstubAllEnvs();
  await closeAll();
});

async function admin<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await secretClient().schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return data as T;
}
async function call<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<{ data: T; error: { code?: string; message?: string } | null }> {
  const { data, error } = await client.schema('api').rpc(fn, args);
  return { data: data as T, error };
}
async function rpc<T>(fn: string, args: Record<string, unknown>, client = editor): Promise<T> {
  const { data, error } = await call<T>(client, fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return data;
}

/** `event` has a page of its own showing its photo and caption, `card` is ordered by hand on /spjold. */
function moduleFor(slug: string): ModuleManifest {
  const title = text({ label: 'Titill', required: true });
  const path = (e: SiteEntry) => `/vidburdir/${e.slug}`;
  return defineModule({
    tenant: slug,
    locale: 'is',
    branding: { name: slug },
    types: [
      defineType({ name: 'event', version: 1, label: 'Viðburður', fields: { title, photo: image({ label: 'Mynd' }) }, preview: { title: 'title' }, orderBy: 'title' }),
      defineType({ name: 'card', version: 1, label: 'Spjald', fields: { title }, preview: { title: 'title' }, orderBy: 'manual' }),
    ],
    structure: [{ type: 'event', label: 'Viðburðir' }, { type: 'card', label: 'Spjöld' }],
    site: {
      event: { path, checks: (e) => [{ path: path(e), expect: 'present' }] },
      card: {
        checks: () => [{ path: '/spjold', expect: 'present' }],
        ordered: (release) => [{ path: '/spjold', ids: release.entries('card').map((e) => e.id) }],
      },
    },
  });
}

type Tenant = { id: string; slug: string };
async function withSite(): Promise<Tenant & { site: BundleSite }> {
  const slug = `s6-${randomUUID().slice(0, 8)}`;
  const module = moduleFor(slug);
  modules.push(module);
  registered.push(module);
  const id = await admin<string>('admin_create_tenant', { p_slug: slug, p_name: slug });
  tenants.push(id);
  await admin('admin_add_membership', { p_tenant_id: id, p_user_id: PERSONAS.editor_demo.id });
  const site = await startBundleSite(module, SECRET);
  sites.push(site);
  await admin('admin_create_site', { p_tenant_id: id, p_base_url: site.origin, p_revalidate_url: `${site.origin}/api/cms/revalidate`, p_preview_url: null, p_webhook_secret: SECRET });
  return { id, slug, site };
}

type Entry = { id: string; version: number };
async function publish(tenant: Tenant, type: string, data: Record<string, unknown>): Promise<Entry> {
  const id = await rpc<string>('create_entry', { p_tenant_id: tenant.id, p_type: type, p_slug: type === 'event' ? `v-${randomUUID().slice(0, 8)}` : null });
  const version = await rpc<number>('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: data, p_schema_version: 1, p_title: null, p_sort_at: null });
  await processAndDeliver(await rpc<string>('request_publish', { p_entry_id: id, p_expected_draft_version: version }), fast);
  return { id, version };
}
async function photo(tenant: Tenant): Promise<string> {
  const id = randomUUID();
  const path = `${tenant.id}/${id}/mynd.jpg`;
  const { error } = await editor.storage.from('media-private').upload(path, TEST_JPEG, { contentType: 'image/jpeg' });
  if (error) throw error;
  await rpc('register_asset', { p_asset_id: id, p_tenant_id: tenant.id, p_original_path: path, p_filename: 'mynd.jpg', ...TEST_JPEG_METADATA });
  return id;
}
/** A release with whatever waits: the automatic release the sweep would build. */
async function release(tenant: Tenant) {
  const result = await deliverTenant(tenant.id, fast);
  expect(result.status, JSON.stringify(result)).toBe('delivered');
  return result.number!;
}

type Row = { version: number; tracked: boolean; state: string | null; read_at: string | null; confirmed_at: string | null };
/** The file's row as the editor's panel reads it. */
const fileRow = async (tenant: Tenant, assetId: string, client = editor) =>
  (await rpc<Row[]>('asset_publication', { p_tenant_id: tenant.id, p_asset_id: assetId }, client))[0];
const orderRow = async (tenant: Tenant, type: string) => (await rpc<Row[]>('type_order_publication', { p_tenant_id: tenant.id, p_type: type }))[0];
const stateOf = (row: Row | undefined) => (row === undefined ? 'no row' : `${row.state ?? 'on the site'}${row.read_at ? ', read' : ''}`);

const details = (assetId: string, caption: string | null) => ({ p_asset_id: assetId, p_focal_x: null, p_focal_y: null, p_default_alt: null, p_caption: caption, p_credit: null });
/** The panel's save of the caption alone (api.save_asset_detail_fields). */
const save = (assetId: string, caption: string | null, client = editor) =>
  rpc<number | null>('save_asset_detail_fields', { p_asset_id: assetId, p_fields: ['caption'], p_focal_x: null, p_focal_y: null, p_default_alt: null, p_caption: caption, p_credit: null }, client);
const restore = (assetId: string, expected: number, caption: string | null, client = editor) =>
  call<number>(client, 'restore_asset_details', { ...details(assetId, caption), p_expected_version: expected });
const stored = async (assetId: string) =>
  (await ownerQuery<{ caption: string | null; version: number }>('select caption, details_version as version from cms.assets where id = $1', [assetId]))[0]!;
/** What the site's pointer names, as the site renders it: the caption is in each entry's image. */
const captionOnSite = (site: BundleSite, _assetId: string) => JSON.stringify(site.rendered()?.entries ?? {});

describe('a caption change, followed to the site', () => {
  it('reads on its way until a delivered release read it and its entry is proven there, then on the site', async () => {
    const tenant = await withSite();
    const picture = await photo(tenant);
    await publish(tenant, 'event', { title: 'Með mynd', photo: { _ref: picture, _kind: 'asset', alt: 'Mynd' } });
    await sweep(fast);
    expect(await fileRow(tenant, picture)).toMatchObject({ tracked: true, state: null });

    const version = await save(picture, 'Nýr myndatexti');
    expect(version).toBe((await stored(picture)).version);
    expect(stateOf(await fileRow(tenant, picture)), 'saved, no release has read it').toBe('pending');
    // The library's read lists it among the recent files.
    expect((await rpc<Array<{ asset_id: string; state: string }>>('asset_publication', { p_tenant_id: tenant.id })).map((r) => [r.asset_id, r.state])).toEqual([[picture, 'pending']]);

    await release(tenant);
    expect(captionOnSite(tenant.site, picture)).toContain('Nýr myndatexti');
    expect(stateOf(await fileRow(tenant, picture)), 'read by the release; the entry not proven yet').toBe('pending, read');

    await sweep(fast);
    const proven = await fileRow(tenant, picture);
    expect(stateOf(proven), 'proven by the sweep').toBe('on the site, read');
    expect(proven!.confirmed_at).not.toBeNull();
  });

  it('an undo puts the earlier caption back, is released like any change, and is proven the same way', async () => {
    const tenant = await withSite();
    await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('asset_undo', $1)`, [tenant.id]);
    const picture = await photo(tenant);
    await publish(tenant, 'event', { title: 'Með mynd', photo: { _ref: picture, _kind: 'asset', alt: 'Mynd' } });
    const opened = (await fileRow(tenant, picture))!.version;
    const changed = await save(picture, 'Rangur texti');
    expect(changed).toBe(opened + 1);
    await release(tenant);
    await sweep(fast);
    expect(captionOnSite(tenant.site, picture)).toContain('Rangur texti');

    const undone = await restore(picture, changed!, null);
    expect(undone).toEqual({ data: changed! + 1, error: null });
    expect(await stored(picture)).toEqual({ caption: null, version: changed! + 1 });
    expect(stateOf(await fileRow(tenant, picture)), 'the undo is a change on its way').toBe('pending');
    await release(tenant);
    expect(captionOnSite(tenant.site, picture)).not.toContain('Rangur texti');
    await sweep(fast);
    expect(stateOf(await fileRow(tenant, picture))).toBe('on the site, read');
  });

  it("refuses an undo after another editor's save, and changes nothing", async () => {
    const tenant = await withSite();
    await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('asset_undo', $1)`, [tenant.id]);
    await admin('admin_add_membership', { p_tenant_id: tenant.id, p_user_id: PERSONAS.editor_labak.id });
    const picture = await photo(tenant);
    const mine = await save(picture, 'Minn texti');
    // The other editor saves after this panel's save, before its undo.
    const theirs = await save(picture, 'Texti hins', other);
    expect(theirs).toBe(mine! + 1);
    const refused = await restore(picture, mine!, null);
    expect(refused.error).toMatchObject({ code: 'P0001', message: 'version_conflict' });
    expect(await stored(picture)).toEqual({ caption: 'Texti hins', version: theirs });
    // A save that changes nothing returns no version: the panel then offers no undo.
    expect(await save(picture, 'Texti hins')).toBeNull();
  });

  it("keeps another editor's focal point that landed after this panel opened, and withdraws this panel's undos", async () => {
    const tenant = await withSite();
    await admin('admin_add_membership', { p_tenant_id: tenant.id, p_user_id: PERSONAS.editor_labak.id });
    const picture = await photo(tenant);
    await save(picture, 'Fyrri texti');
    // Editor 1 opens the panel: the version first, then the values (as loadLibraryFile reads them).
    const opened = (await fileRow(tenant, picture))!.version;
    let chain = startChain(opened, { focal: null, alt: null, caption: 'Fyrri texti', credit: null });
    // Editor 2's focal point lands.
    const theirs = await rpc<number>('save_asset_detail_fields', { p_asset_id: picture, p_fields: ['focal'], p_focal_x: 0.3, p_focal_y: 0.6, p_default_alt: null, p_caption: null, p_credit: null }, other);
    expect(theirs).toBe(opened + 1);
    // Editor 1 saves the caption alone, as the panel's action does: nothing read first.
    const mine = await rpc<number>('save_asset_detail_fields', { p_asset_id: picture, p_fields: ['caption'], p_focal_x: null, p_focal_y: null, p_default_alt: null, p_caption: 'Nýr texti', p_credit: null });
    expect(mine).toBe(opened + 2);
    expect(await ownerQuery('select focal_x, focal_y, caption from cms.assets where id = $1', [picture])).toEqual([{ focal_x: 0.3, focal_y: 0.6, caption: 'Nýr texti' }]);
    chain = afterSave(chain, { version: mine, written: { caption: 'Nýr texti' } });
    expect(chain.undos).toEqual({});
    expect(chain.version).toBeNull();
  });

  it('is read by members only: another tenant\'s editor reads no row', async () => {
    const tenant = await withSite();
    const picture = await photo(tenant);
    await save(picture, 'Texti');
    expect(await fileRow(tenant, picture, other)).toBeUndefined();
    expect(await rpc<unknown[]>('asset_publication', { p_tenant_id: tenant.id }, other)).toEqual([]);
    expect(await rpc<unknown[]>('type_order_publication', { p_tenant_id: tenant.id }, other)).toEqual([]);
  });
});

describe('a new order, followed to the site', () => {
  it('reads on its way until a delivered release read it and its declared page shows it, then on the site', async () => {
    const tenant = await withSite();
    const cards: Entry[] = [];
    for (const title of ['Eitt', 'Tvö', 'Þrjú']) cards.push(await publish(tenant, 'card', { title }));
    await sweep(fast);
    const [one, , three] = cards as [Entry, Entry, Entry];

    await rpc('move_entry', { p_entry_id: one.id, p_target_id: three.id, p_place: 'before' });
    expect(stateOf(await orderRow(tenant, 'card'))).toBe('pending');
    await release(tenant);
    expect(stateOf(await orderRow(tenant, 'card')), 'read; the page not checked yet').toBe('pending, read');
    await sweep(fast);
    expect(stateOf(await orderRow(tenant, 'card'))).toBe('on the site, read');
  });
});
