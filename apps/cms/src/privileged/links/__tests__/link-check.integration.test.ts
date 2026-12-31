// The weekly link check (ST-03) against the local stack: entries published by the real worker, their links read from
// the delivered release, weeks of sweeps by a clock of the test's own, and what an editor is told in between. **No
// address is asked over a network: `ask` is always the test's.** The rules for asking are ask.test.ts's, and every
// order of answers tests/database/155_link_check's. The switch gets rows for these tenants alone, and they are taken
// away again after each test, so that no other test's sweep finds anything to ask.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineModule, defineType, link, richText, text, video, type ModuleManifest } from '@litljomi/cms-schema';
import { editorClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery } from '../../../../../../tests/integration/src/sql.ts';
import { readLinkCounts, readLinks } from '@/editor/server/links';
import { modules } from '@/modules/registry';
import { createAdminClient } from '../../admin-client';
import { processAndDeliver } from '../../worker/pipeline';
import type { Answer } from '../ask';
import { checkLinks, LINKS_PER_SWEEP } from '../link-check';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ME = PERSONAS.editor_demo;
const WORKS: Answer = { verdict: 'works', status: 200 };
const GONE: Answer = { verdict: 'gone', status: 404 };
const UNCLEAR: Answer = { verdict: 'unclear', status: null };

let editor: SupabaseClient;
const registered: ModuleManifest[] = [];
const tenants: string[] = [];

async function admin<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await secretClient().schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return data as T;
}
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await editor.schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return data as T;
}

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  editor = await editorClient('editor_demo');
});
beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await ownerQuery(`delete from cms.feature_switches where feature = 'link_check' and tenant_id = any($1)`, [tenants]);
  await checkLinks(service(), { ask: async () => Promise.reject(new Error('nothing is on')) });
  for (const id of tenants.splice(0)) await admin('admin_set_tenant_status', { p_tenant_id: id, p_status: 'suspended' });
});
afterAll(async () => {
  for (const m of registered) modules.splice(modules.indexOf(m), 1);
  vi.unstubAllEnvs();
  await closeAll();
});

const service = () => createAdminClient();
const mine = () => editor.schema('api') as never;

type Tenant = { id: string; slug: string };
async function start(on = true): Promise<Tenant> {
  const slug = `lc-${randomUUID().slice(0, 8)}`;
  const module = defineModule({
    tenant: slug,
    locale: 'is',
    branding: { name: slug },
    types: [defineType({ name: 'page', version: 1, label: 'Síða', fields: { title: text({ label: 'Titill', required: true }), body: richText({ label: 'Texti' }), link: link({ label: 'Tengill' }), film: video({ label: 'Myndband' }) }, preview: { title: 'title' }, orderBy: 'title' })],
    structure: [{ type: 'page', label: 'Síður' }],
    site: { page: { path: (e) => `/${e.slug}`, checks: () => [] } },
  });
  modules.push(module);
  registered.push(module);
  const id = await admin<string>('admin_create_tenant', { p_slug: slug, p_name: `Vefur ${slug}` });
  tenants.push(id);
  await admin('admin_add_membership', { p_tenant_id: id, p_user_id: ME.id });
  if (on) await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('link_check', $1)`, [id]);
  return { id, slug };
}
const body = (...hrefs: string[]) => ({ type: 'doc', content: [{ type: 'paragraph', content: hrefs.map((href, i) => ({ type: 'text', text: `tengill ${i} `, marks: [{ type: 'link', attrs: { href } }] })) }] });
type Entry = { id: string; version: number };
async function publish(tenant: Tenant, data: object, entry?: Entry): Promise<Entry> {
  const title = `Síða ${randomUUID().slice(0, 6)}`;
  const at = entry ?? { id: await rpc<string>('create_entry', { p_tenant_id: tenant.id, p_type: 'page', p_slug: `s-${randomUUID().slice(0, 8)}` }), version: 1 };
  const version = await rpc<number>('save_draft', { p_entry_id: at.id, p_expected_version: at.version, p_data: { title, ...data }, p_schema_version: 1, p_title: title, p_sort_at: null });
  await processAndDeliver(await rpc<string>('request_publish', { p_entry_id: at.id, p_expected_draft_version: version }), { pollMs: 50, timeoutMs: 1_500 });
  return { id: at.id, version };
}
/** A run of the sweep's step at a time, against a web that answers from `web`; answers what it asked. */
async function sweepAt(now: number, web: Record<string, Answer> = {}): Promise<string[]> {
  const asked: string[] = [];
  await checkLinks(service(), { now: () => now, pause: async () => {}, ask: async (address) => (asked.push(address), web[address] ?? WORKS) });
  return asked.sort();
}
const told = async (tenant: Tenant) => {
  const read = await readLinks(mine(), tenant.id, ['broken', 'repaired', 'uncertain']);
  if (!read.ok) throw new Error(read.code);
  return read.value.map(({ link: l, entries }) => [l.address, l.state, entries.map((e) => e.id).sort()]);
};

const A = 'https://a.example/x';
const B = 'https://b.example/y';

describe('the weekly link check', () => {
  it('reads every kind of link in what is published, once each, and asks a video\'s provider', async () => {
    const tenant = await start();
    const one = await publish(tenant, { body: body(`${A}#kafli`, 'mailto:a@a.example', '/um-okkur'), link: { href: B }, film: { url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Myndband', still: null } });
    const two = await publish(tenant, { body: body(A) });
    const asked = await sweepAt(Date.now());
    expect(asked).toEqual([A, B, expect.stringContaining('https://www.youtube.com/oembed?')]);
    const rows = await ownerQuery<{ address: string; entry_ids: string[] }>('select address, entry_ids from cms.link_checks where tenant_id = $1 order by address', [tenant.id]);
    expect(rows.map((r) => [r.address, [...r.entry_ids].sort()])).toEqual([[A, [one.id, two.id].sort()], [B, [one.id]], [expect.stringMatching(/youtu\.?be/), [one.id]]]);
  });

  it('calls a link broken the second day, tells of it, and says for a week that it is repaired', async () => {
    const tenant = await start();
    const e = await publish(tenant, { body: body(A, B) });
    const t0 = Date.now() - 40 * DAY;
    await sweepAt(t0, { [A]: GONE, [B]: UNCLEAR });
    expect(await told(tenant)).toEqual([[B, 'uncertain', [e.id]]]);
    expect(await sweepAt(t0 + 19 * HOUR, { [A]: GONE })).toEqual([]);
    expect(await sweepAt(t0 + 21 * HOUR, { [A]: { verdict: 'gone', status: 410 } })).toEqual([A]);
    expect(await told(tenant)).toEqual([[A, 'broken', [e.id]], [B, 'uncertain', [e.id]]]);
    expect(await readLinkCounts(mine(), tenant.id)).toEqual({ ok: true, value: { broken: 1, repaired: 0, newest: expect.any(String) } });
    // Not daily.
    expect(await sweepAt(t0 + 6 * DAY)).toEqual([]);
    expect(await sweepAt(t0 + 8 * DAY, { [A]: GONE })).toEqual([A, B]);
    // „For a week“ goes by the reader's clock: it is found to work today.
    expect(await sweepAt(Date.now())).toEqual([A, B]);
    expect(await told(tenant)).toEqual([[A, 'repaired', [e.id]]]);
    await ownerQuery(`update cms.link_checks set repaired_at = repaired_at - interval '7 days' where tenant_id = $1`, [tenant.id]);
    expect(await told(tenant)).toEqual([]);
  });

  it('tells when a link was found broken, not when it first failed, so one that wavered is new when it is told of', async () => {
    const tenant = await start();
    await publish(tenant, { body: body(A, B) });
    const t0 = Date.now() - 40 * DAY;
    const newest = async () => {
      const read = await readLinkCounts(mine(), tenant.id);
      if (!read.ok) throw new Error(read.code);
      return read.value.newest === null ? null : Date.parse(read.value.newest);
    };
    await sweepAt(t0, { [A]: GONE, [B]: GONE });
    await sweepAt(t0 + DAY, { [A]: UNCLEAR, [B]: GONE });
    expect(await newest()).toBe(t0 + DAY);
    // Told of for the first time today, though it failed first on the same day as the other.
    await sweepAt(t0 + 9 * DAY, { [A]: GONE, [B]: UNCLEAR });
    expect(await newest()).toBe(t0 + 9 * DAY);
    // One that was told of before and wavers since is not new.
    await sweepAt(t0 + 17 * DAY, { [A]: GONE, [B]: GONE });
    expect(await newest()).toBe(t0 + 9 * DAY);
  });

  it('takes a corrected link off the list with the next sweep, without asking it', async () => {
    const tenant = await start();
    const e = await publish(tenant, { body: body(A), link: { href: B } });
    const other = await publish(tenant, { body: body(B) });
    const t0 = Date.now() - 2 * DAY;
    await sweepAt(t0, { [A]: GONE, [B]: GONE });
    await sweepAt(t0 + DAY, { [A]: GONE, [B]: GONE });
    expect((await told(tenant)).map(([address]) => address)).toEqual([A, B]);
    await publish(tenant, { body: body('https://new.example/') }, e);
    expect(await sweepAt(t0 + DAY + HOUR)).toEqual(['https://new.example/']);
    expect(await told(tenant)).toEqual([[B, 'broken', [other.id]]]);
  });

  it('asks a few in a sweep, for each tenant in turn, and the rest in the next', async () => {
    const [big, small] = [await start(), await start()];
    const many = Array.from({ length: LINKS_PER_SWEEP * 2 }, (_, i) => `https://many.example/${i}`);
    await publish(big, { body: body(...many) });
    await publish(small, { body: body(A) });
    const now = Date.now();
    const first = await sweepAt(now);
    expect(first).toHaveLength(LINKS_PER_SWEEP);
    expect(first).toContain(A);
    const rest = [...(await sweepAt(now + 60_000)), ...(await sweepAt(now + 120_000)), ...(await sweepAt(now + 180_000))];
    expect([...first, ...rest].sort()).toEqual([A, ...many].sort());
  });

  it('gives an address to one sweep only, and asks again when a result never came', async () => {
    const tenant = await start();
    await publish(tenant, { body: body(A, B) });
    const now = Date.now();
    // The run is cut off while it asks: its claim stands.
    let stuck = () => {};
    const cut = checkLinks(service(), { now: () => now, pause: async () => {}, ask: () => new Promise<Answer>((done) => (stuck = () => done(GONE))) });
    await vi.waitFor(async () => expect(await ownerQuery('select 1 from cms.link_checks where tenant_id = $1 and claimed_at is not null', [tenant.id])).toHaveLength(1), { timeout: 5_000 });
    expect(await sweepAt(now)).toEqual([]);
    await ownerQuery(`update cms.link_checks set claimed_at = claimed_at - interval '6 minutes' where tenant_id = $1 and claimed_at is not null`, [tenant.id]);
    expect(await sweepAt(now)).toEqual([A, B]);
    // And the late answer says nothing.
    stuck();
    await cut;
    expect(await ownerQuery('select state from cms.link_checks where tenant_id = $1', [tenant.id])).toEqual([{ state: 'works' }, { state: 'works' }]);
  });

  it('does nothing without the switch, and forgets everything when it is turned off', async () => {
    const off = await start(false);
    await publish(off, { body: body('https://off.example/') });
    const tenant = await start();
    await publish(tenant, { body: body(A) });
    const now = Date.now();
    expect(await sweepAt(now - DAY, { [A]: GONE })).toEqual([A]);
    await sweepAt(now, { [A]: GONE });
    expect(await told(tenant)).toHaveLength(1);
    await ownerQuery(`delete from cms.feature_switches where feature = 'link_check' and tenant_id = $1`, [tenant.id]);
    expect(await told(tenant)).toEqual([]);
    expect(await sweepAt(now + 30 * DAY)).toEqual([]);
    expect(await ownerQuery('select tenant_id from cms.link_checks where tenant_id = $1 union all select tenant_id from cms.link_reads where tenant_id = $1', [tenant.id])).toEqual([]);
  });
});
