// „Deila forskoðun“ against the local stack (architecture §7.5): a link made with an editor's own session, read, opened
// and answered by the handlers of the reader's three routes, and what the preview endpoint serves for it. The steps
// alone are 157_shared_preview.test.sql's and shared.test.ts's; this is the whole path, and what happens at once.
// Each tenant is made here, with a module, a site and a switch of its own, and is suspended after the file.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineModule, defineType, image, text, type ModuleManifest } from '@litljomi/cms-schema';
import { editorClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery, pgAs } from '../../../../../../tests/integration/src/sql.ts';
import { loadShared } from '@/editor/shared-preview';
import { newSharedPreviewKey } from '@/lib/shared-preview-key';
import type { SupabaseClient as AppClient } from '@/lib/supabase/types';
import { modules } from '@/modules/registry';
import { createAdminClient } from '../../admin-client';
import { processAndDeliver } from '../../worker/pipeline';
import { TEST_JPEG, TEST_JPEG_METADATA } from '../../worker/__tests__/test-image';
import { handlePreviewRequest, type PreviewBundle } from '../endpoint';
import { handleSharedAnswer, handleSharedOpen, handleSharedRead, type SharedDeps } from '../shared';
import { mintPreviewToken } from '../token';

const ORIGIN = 'http://cms.local';
const now = () => Date.now() / 1000;
const deps = (): SharedDeps => ({ admin: createAdminClient(), nowSeconds: now });
const registered: ModuleManifest[] = [];
const tenants: string[] = [];
let editor: SupabaseClient;
let stranger: SupabaseClient;

const call = async <T>(c: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await c.schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
};
const rpc = <T>(fn: string, args: Record<string, unknown>) => call<T>(editor, fn, args);
const admin = <T>(fn: string, args: Record<string, unknown>) => call<T>(secretClient(), fn, args);

type Tenant = { id: string; slug: string };
type Entry = { id: string; version: number };

async function tenant(): Promise<Tenant> {
  const slug = `sp-${randomUUID().slice(0, 8)}`;
  const module = defineModule({
    tenant: slug,
    locale: 'is',
    branding: { name: slug },
    types: [defineType({ name: 'page', version: 1, label: 'Síða', fields: { title: text({ label: 'Titill', required: true }), lead: text({ label: 'Inngangur' }), photo: image({ label: 'Mynd' }) }, preview: { title: 'title' }, orderBy: 'title' })],
    structure: [{ type: 'page', label: 'Síður' }],
    site: { page: { path: (e) => `/${e.slug}`, checks: () => [] } },
  });
  modules.push(module);
  registered.push(module);
  const id = await admin<string>('admin_create_tenant', { p_slug: slug, p_name: `Vefur ${slug}` });
  tenants.push(id);
  await admin('admin_add_membership', { p_tenant_id: id, p_user_id: PERSONAS.editor_demo.id });
  const base = 'http://127.0.0.1:3196';
  await admin('admin_create_site', { p_tenant_id: id, p_base_url: base, p_revalidate_url: `${base}/api/cms/revalidate`, p_preview_url: `${base}/api/cms/preview`, p_webhook_secret: `webhook-secret-of-the-shared-test-${slug}`, p_preview_secret: `preview-secret-of-the-shared-test-${slug}` });
  await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('shared_preview', $1)`, [id]);
  return { id, slug };
}
const save = async (e: Entry, title: string): Promise<void> => {
  e.version = await rpc<number>('save_draft', { p_entry_id: e.id, p_expected_version: e.version, p_data: { title, lead: `Um ${title}` }, p_schema_version: 1, p_title: title, p_sort_at: null });
};
async function entry(of: Tenant, title: string): Promise<Entry> {
  const e = { id: await rpc<string>('create_entry', { p_tenant_id: of.id, p_type: 'page', p_slug: `s-${randomUUID().slice(0, 8)}` }), version: 1 };
  await save(e, title);
  return e;
}
const publish = async (e: Entry) => processAndDeliver(await rpc<string>('request_publish', { p_entry_id: e.id, p_expected_draft_version: e.version }), { pollMs: 50, timeoutMs: 1_500 });

async function share(e: Entry, question = 'Er þetta rétt?'): Promise<{ key: string; id: string }> {
  const { key, hash } = newSharedPreviewKey();
  return { key, id: await rpc<string>('share_preview', { p_entry_id: e.id, p_expected_version: e.version, p_question: question, p_key_hash: hash }) };
}
const post = async (handler: (req: Request, d: () => SharedDeps) => Promise<Response>, body: object, headers: Record<string, string> = {}) => {
  const res = await handler(new Request(`${ORIGIN}/api/shared-preview/x`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), deps);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const read = (key: string) => post(handleSharedRead, { key });
const open = (key: string) => post(handleSharedOpen, { key });
const answer = (key: string, copy: number, over: object = {}) => post(handleSharedAnswer, { key, copy, name: 'Jóna Jónsdóttir', verdict: 'ok', ...over });
const ENDED = { status: 404, body: { error: 'ended' } };

const tokenOf = (opened: { body: Record<string, unknown> }) => new URL(opened.body.url as string).searchParams.get('token')!;
const serve = async (of: Tenant, token: string, over: { signMedia?: undefined } = {}) => {
  const res = await handlePreviewRequest(new Request(`${ORIGIN}/api/preview/${of.slug}`, { headers: { authorization: `Bearer ${token}` } }), of.slug, async () => ({ admin: createAdminClient(), nowSeconds: now, stackUrl: env.apiUrl, signMedia: async () => new Map(), ...over }));
  return { status: res.status, body: (await res.json()) as PreviewBundle & { error?: string } };
};
const titleOf = (served: { body: PreviewBundle }, id: string) => Object.values(served.body.entries).flat().find((e) => e.id === id)?.title;
const editorToken = async (e: Entry) => {
  const made = await mintPreviewToken({ editor: editor as unknown as AppClient, admin: createAdminClient(), nowSeconds: now }, { entryId: e.id });
  if (!made.ok) throw new Error(made.failure);
  return made.token;
};
const seen = (of: Tenant, e: Entry) => loadShared(editor.schema('api') as unknown as AppClient, of.id, e.id);

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  editor = await editorClient('editor_demo');
  stranger = await editorClient('editor_labak');
});
afterAll(async () => {
  for (const m of registered) modules.splice(modules.indexOf(m), 1);
  await ownerQuery(`delete from cms.feature_switches where feature = 'shared_preview' and tenant_id = any($1::uuid[])`, [tenants]);
  for (const id of tenants) await admin('admin_set_tenant_status', { p_tenant_id: id, p_status: 'suspended' });
  vi.unstubAllEnvs();
  await closeAll();
});

let on: Tenant;
let page: Entry;
beforeEach(async () => {
  on = await tenant();
  page = await entry(on, 'Fyrsta gerð');
  await publish(page);
  await save(page, 'Önnur gerð');
});

it('the whole path: the copy that was shared is what opens, until an editor shows a newer one, and an answer is to the copy it was given on', async () => {
  const { key, id } = await share(page);
  expect(await read(key)).toEqual({ status: 200, body: { workspace: `Vefur ${on.slug}`, question: 'Er þetta rétt?', copy: 1 } });
  const opened = await open(key);
  expect(opened).toMatchObject({ status: 200, body: { copy: 1 } });
  const token = tokenOf(opened);

  const shared = page.version;
  await save(page, 'Þriðja gerð');
  const served = await serve(on, token);
  expect(served.status).toBe(200);
  expect(titleOf(served, page.id)).toBe('Önnur gerð');
  expect(served.body.preview).toEqual({ entryId: page.id, draftVersion: shared, expiresAt: expect.any(Number), name: 'Önnur gerð', gaps: [] });
  // The editor's own preview goes on following the draft.
  expect(titleOf(await serve(on, await editorToken(page)), page.id)).toBe('Þriðja gerð');

  expect(await rpc('update_shared_preview', { p_entry_id: page.id, p_expected_version: page.version })).toBe(2);
  expect(await answer(key, 1)).toEqual({ status: 409, body: { error: 'changed' } });
  expect(await open(key)).toMatchObject({ status: 200, body: { copy: 2 } });
  expect(titleOf(await serve(on, token), page.id)).toBe('Þriðja gerð');
  expect(await answer(key, 2, { verdict: 'change', comment: '<b>Röng</b> dagsetning' })).toEqual({ status: 200, body: { answered: true } });

  const { link, answers } = await seen(on, page);
  expect(link).toMatchObject({ id, copy: 2, draft_version: page.version });
  expect(answers).toEqual([expect.objectContaining({ name: 'Jóna Jónsdóttir', verdict: 'change', comment: '<b>Röng</b> dagsetning', draft_version: page.version })]);

  expect(await rpc('close_shared_preview', { p_entry_id: page.id })).toBe(true);
  expect((await serve(on, token)).status).not.toBe(200);
  for (const ended of [await read(key), await open(key), await answer(key, 2)]) expect(ended).toEqual(ENDED);
  // The answer stays with the entry, and the frozen copy is gone.
  expect((await seen(on, page)).answers).toHaveLength(1);
  expect(await ownerQuery('select data, files, closed_at is null as open from cms.shared_previews where id = $1', [id])).toEqual([{ data: null, files: null, open: false }]);
});

it("a file's caption is frozen with the draft it stands in, and another entry is read as published, never as its draft", async () => {
  const photo = randomUUID();
  const path = `${on.id}/${photo}/mynd.jpg`;
  const { error } = await editor.storage.from('media-private').upload(path, TEST_JPEG, { contentType: 'image/jpeg' });
  if (error) throw error;
  await rpc('register_asset', { p_asset_id: photo, p_tenant_id: on.id, p_original_path: path, p_filename: 'mynd.jpg', ...TEST_JPEG_METADATA });
  const describe = (p_caption: string, p_credit: string | null) => rpc('update_asset_text', { p_asset_id: photo, p_default_alt: 'Hús', p_caption, p_credit });
  await describe('Myndin sem deilt var', 'Jóna');
  page.version = await rpc<number>('save_draft', { p_entry_id: page.id, p_expected_version: page.version, p_data: { title: 'Með mynd', photo: { _ref: photo, _kind: 'asset', alt: 'Hús' } }, p_schema_version: 1, p_title: 'Með mynd', p_sort_at: null });
  const other = await entry(on, 'Birt við hliðina');
  await publish(other);
  await save(other, 'Uppkast við hliðina');

  const { key } = await share(page);
  const token = tokenOf(await open(key));
  // The files' addresses are signed by the storage itself here: without one a file isn't shown at all.
  const shown = async () => {
    const served = await serve(on, token, { signMedia: undefined });
    expect(served.status).toBe(200);
    expect(titleOf(served, other.id)).toBe('Birt við hliðina');
    return (Object.values(served.body.entries).flat().find((e) => e.id === page.id)!.data as { photo: { url: string } }).photo;
  };
  expect(await shown()).toMatchObject({ url: expect.stringContaining(photo), caption: 'Myndin sem deilt var', credit: 'Jóna' });

  expect((await answer(key, 1)).status).toBe(200);
  await describe('Texti sem ekki átti að sjást', null);
  expect(await shown()).toMatchObject({ caption: 'Myndin sem deilt var', credit: 'Jóna' });
  expect((await seen(on, page)).link).toMatchObject({ copy: 1, draft_version: page.version, files_changed: true });

  expect(await rpc('update_shared_preview', { p_entry_id: page.id, p_expected_version: page.version })).toBe(2);
  expect(await shown()).toMatchObject({ caption: 'Texti sem ekki átti að sjást', credit: null });
  const after = await seen(on, page);
  expect(after.link).toMatchObject({ copy: 2, files_changed: false });
  // „Í lagi“ was said of the older caption, and is not of this one, though the draft is at the same version.
  expect(after.answers).toEqual([expect.objectContaining({ verdict: 'ok', draft_version: page.version, copy_replaced: true, link_open: true })]);
});

describe('a token opens what it was made for, and nothing else', () => {
  it("a link's id never falls through to the entry, and an entry's id never shows a frozen copy", async () => {
    const { key, id } = await share(page);
    const token = tokenOf(await open(key));
    await rpc('close_shared_preview', { p_entry_id: page.id });
    // Closed with no answer, the row is gone, and its id is nothing at all.
    expect(await ownerQuery('select 1 from cms.shared_previews where id = $1', [id])).toEqual([]);
    expect((await serve(on, token)).status).not.toBe(200);
    await share(page);
    expect((await serve(on, token)).status).not.toBe(200);
    await save(page, 'Nýjasta gerð');
    expect(titleOf(await serve(on, await editorToken(page)), page.id)).toBe('Nýjasta gerð');
  });
  it("is of one tenant: another tenant's address refuses it", async () => {
    const other = await tenant();
    const token = tokenOf(await open((await share(page)).key));
    expect((await serve(other, token)).status).toBe(401);
  });
});

describe('who may do what', () => {
  it("another tenant's editor makes, changes, reads and removes nothing", async () => {
    const { key } = await share(page);
    await answer(key, 1);
    const [row] = await ownerQuery<{ id: string }>('select id from cms.shared_preview_answers where entry_id = $1', [page.id]);
    const { hash } = newSharedPreviewKey();
    await expect(call(stranger, 'share_preview', { p_entry_id: page.id, p_expected_version: page.version, p_question: 'x', p_key_hash: hash })).rejects.toThrow('not_found');
    await expect(call(stranger, 'update_shared_preview', { p_entry_id: page.id, p_expected_version: page.version })).rejects.toThrow('not_found');
    await expect(call(stranger, 'close_shared_preview', { p_entry_id: page.id })).rejects.toThrow('not_found');
    expect(await call(stranger, 'remove_preview_answer', { p_answer_id: row!.id })).toBe(false);
    for (const view of ['shared_preview_list', 'preview_answer_list']) expect((await stranger.schema('api').from(view).select('id').eq('entry_id', page.id)).data).toEqual([]);
    expect((await read(key)).status).toBe(200);
  });
  it('an editor can not read the hash of a key, and calls none of the functions of the server', async () => {
    const { key } = await share(page);
    const listed = await editor.schema('api').from('shared_preview_list').select('*').eq('entry_id', page.id);
    expect(Object.keys(listed.data![0]!)).not.toContain('key_hash');
    expect((await editor.schema('api').from('shared_preview_list').select('key_hash')).error).not.toBeNull();
    for (const [fn, args] of [
      ['worker_shared_preview', { p_id: null, p_key_hash: newSharedPreviewKey().hash }],
      ['worker_end_shared_previews', {}],
    ] as const) expect((await editor.schema('api').rpc(fn, args)).error).not.toBeNull();
    expect((await read(key)).status).toBe(200);
  });
  it('a post of another origin, or without one, does nothing', async () => {
    const { key } = await share(page);
    expect((await post(handleSharedAnswer, { key, copy: 1, name: 'x', verdict: 'ok' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post(handleSharedAnswer, { key, copy: 1, name: 'x', verdict: 'ok' }, { 'content-type': 'text/plain' })).status).toBe(400);
    expect((await seen(on, page)).answers).toEqual([]);
  });
});

describe('what ends a link, each with the one answer and an open preview with it', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['the entry, which has never been published, goes in the trash', () => rpc('trash_entry', { p_entry_id: page.id })],
    ['the switch is turned off', () => ownerQuery(`delete from cms.feature_switches where feature = 'shared_preview' and tenant_id = $1`, [on.id])],
    ['the tenant is suspended', () => admin('admin_set_tenant_status', { p_tenant_id: on.id, p_status: 'suspended' })],
    ['the person who made it is no longer a member', () => ownerQuery('delete from cms.memberships where tenant_id = $1 and user_id = $2', [on.id, PERSONAS.editor_demo.id])],
    ['another link takes its place', () => share(page)],
  ])('%s', async (what, end) => {
    if (what.includes('trash')) page = await entry(on, 'Aldrei birt');
    const { key } = await share(page);
    const token = tokenOf(await open(key));
    expect((await serve(on, token)).status).toBe(200);
    await end();
    for (const ended of [await read(key), await open(key), await answer(key, 1)]) expect(ended).toEqual(ENDED);
    expect((await serve(on, token)).status).not.toBe(200);
  });
  it('a key there never was gets the same', async () => {
    const { key } = newSharedPreviewKey();
    for (const never of [await read(key), await open(key), await answer(key, 1)]) expect(never).toEqual(ENDED);
  });
});

describe('at once', () => {
  it('of 25 answers sent together, 20 are taken', async () => {
    const { key } = await share(page);
    const all = await Promise.all(Array.from({ length: 25 }, (_, i) => answer(key, 1, { name: `Nr. ${i}` })));
    expect(all.filter((a) => a.status === 200)).toHaveLength(20);
    expect(all.filter((a) => a.body.error === 'full')).toHaveLength(5);
    expect((await seen(on, page)).answers).toHaveLength(20);
  });
  it('an answer that meets a new copy on its way waits, and is refused', async () => {
    const { key } = await share(page);
    await save(page, 'Seinni gerð');
    const c = await pgAs('editor_demo');
    await c.query('select api.update_shared_preview($1, $2)', [page.id, page.version]);
    const late = answer(key, 1);
    await new Promise((done) => setTimeout(done, 300));
    await c.query('commit');
    expect(await late).toEqual({ status: 409, body: { error: 'changed' } });
    expect((await seen(on, page)).answers).toEqual([]);
  });
  it('two links made together leave one open', async () => {
    const made = await Promise.all([share(page), share(page)]);
    const statuses = await Promise.all(made.map(async ({ key }) => (await read(key)).status));
    expect(statuses.sort()).toEqual([200, 404]);
  });
});
