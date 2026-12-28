// „Send again“ against the local stack, through the worker's real path (decision 107, point 4;
// migration 20261220170200_send_again; spec §6, §7.4; docs/plans/publishing-architecture.md, sections
// 2.4 and 3.6, stage 5). As site-proofs.integration.test.ts: a tenant of its own per test, with a module
// registered for the run only, and a site that renders whatever the tenant's pointer names. The switch
// `send_again` gets a row for that tenant alone. What the database refuses is in 133_send_again.
// The last test asks through the editor's own server action („Reyna aftur“ at the site line, stage 6).
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineModule, defineType, text, type ModuleManifest, type SiteEntry } from '@litljomi/cms-schema';
import { editorClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { askedTenSecondsAgo, closeAll, closeClient, expectBlocked, ownerQuery, pgAs } from '../../../../../../tests/integration/src/sql.ts';
import { displayState, PUBLICATION_STATUS_COLUMNS, type PublicationStatusRow } from '@/editor/publish/status';
import { modules } from '@/modules/registry';
import { t } from '@/i18n/is';
import { createAdminClient } from '../../admin-client';
import { deliverTenant } from '../deliver';
import { processAndDeliver, sweep } from '../pipeline';
import { processRequestById } from '../process-request';
import { startBundleSite, type BundleSite } from './bundle-site';

// The editor's server action runs with the session this file gives it (shared through globalThis, as the
// integration files run in one process: see conflict.integration.test.ts), and its trigger after the
// response is left to the test, which runs the worker itself.
const session = vi.hoisted(() => ((globalThis as { editorSession?: { current: unknown } }).editorSession ??= { current: null }));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: async () => session.current }));
vi.mock('next/server', () => ({ after: () => undefined }));
const { requestRedeliverAction } = await import('@/app/(editor)/t/[tenant]/publish-actions');

const fast = { pollMs: 50, timeoutMs: 1_500 };
const miss = { pollMs: 50, timeoutMs: 300 };
const SECRET = 'send-again-secret';
const MINUTE = 60_000;

let editor: SupabaseClient;
const registered: ModuleManifest[] = [];
const tenants: string[] = [];
const sites: BundleSite[] = [];

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  editor = await editorClient('editor_demo');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await ownerQuery(`delete from cms.feature_switches where feature = 'send_again'`);
  for (const id of tenants.splice(0)) await admin('admin_set_tenant_status', { p_tenant_id: id, p_status: 'suspended' });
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
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await editor.schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return data as T;
}

function moduleFor(slug: string): ModuleManifest {
  const path = (e: SiteEntry) => `/vidburdir/${e.slug}`;
  const at = (e: SiteEntry, release: { entries(t: string): SiteEntry[] }) => (release.entries(e.type).some((x) => x.id === e.id) ? ('present' as const) : ('absent' as const));
  return defineModule({
    tenant: slug,
    locale: 'is',
    branding: { name: slug },
    types: [defineType({ name: 'event', version: 1, label: 'Viðburður', fields: { title: text({ label: 'Titill', required: true }) }, preview: { title: 'title' }, orderBy: 'title' })],
    structure: [{ type: 'event', label: 'Viðburðir' }],
    site: { event: { path, checks: (e, release) => [{ path: path(e), expect: at(e, release) }, { path: '/vidburdir', expect: at(e, release) }] } },
  });
}

type Tenant = { id: string; site: BundleSite; siteId: string };
/** A tenant with its site, the switch on, and one entry that stays published, so that the list page always answers. */
async function start(): Promise<Tenant> {
  const slug = `sa-${randomUUID().slice(0, 8)}`;
  const module = moduleFor(slug);
  modules.push(module);
  registered.push(module);
  const id = await admin<string>('admin_create_tenant', { p_slug: slug, p_name: slug });
  tenants.push(id);
  await admin('admin_add_membership', { p_tenant_id: id, p_user_id: PERSONAS.editor_demo.id });
  const site = await startBundleSite(module, SECRET);
  sites.push(site);
  const siteId = await admin<string>('admin_create_site', { p_tenant_id: id, p_base_url: site.origin, p_revalidate_url: `${site.origin}/api/cms/revalidate`, p_preview_url: null, p_webhook_secret: SECRET });
  await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('send_again', $1)`, [id]);
  await publish({ id, site, siteId }, 'Stendur');
  return { id, site, siteId };
}

type Entry = { id: string; slug: string; version: number };
type Options = Parameters<typeof processAndDeliver>[1];
const save = (id: string, version: number, title: string) =>
  rpc<number>('save_draft', { p_entry_id: id, p_expected_version: version, p_data: { title }, p_schema_version: 1, p_title: title, p_sort_at: null });
const askPublish = (e: Entry) => rpc<string>('request_publish', { p_entry_id: e.id, p_expected_draft_version: e.version });
const askAway = (e: Entry) => rpc<string>('request_unpublish', { p_entry_id: e.id });
// The entry's requests are first moved ten seconds back: a send again is refused within five seconds of
// the entry's newest request (20261221110000_send_again_dating.sql).
const askAgain = async (e: Entry, version = e.version) => {
  await askedTenSecondsAgo(e.id);
  return rpc<string>('request_redeliver', { p_entry_id: e.id, p_expected_draft_version: version });
};
async function publish(tenant: Tenant, title: string, options: Options = fast): Promise<Entry> {
  const slug = `v-${randomUUID().slice(0, 8)}`;
  const id = await rpc<string>('create_entry', { p_tenant_id: tenant.id, p_type: 'event', p_slug: slug });
  const e = { id, slug, version: await save(id, 1, title) };
  await processAndDeliver(await askPublish(e), options);
  return e;
}
async function sendAgain(e: Entry, options: Options = fast): Promise<string> {
  const id = await askAgain(e);
  await processAndDeliver(id, options);
  return id;
}

const page = (e: Entry) => `/vidburdir/${e.slug}`;
const request = async (id: string) =>
  (await ownerQuery<{ status: string; error: unknown; revision_id: string | null; number: number | null }>(
    'select q.status, q.error, q.revision_id, r.number from cms.publish_requests q left join cms.releases r on r.id = q.release_id where q.id = $1',
    [id],
  ))[0]!;
const releases = async (tenant: Tenant) => (await ownerQuery<{ n: number }>('select count(*)::int as n from cms.releases where tenant_id = $1', [tenant.id]))[0]!.n;
/** Everything of an entry that a send again must leave as it is. */
const content = async (e: Entry) =>
  (await ownerQuery(
    `select to_jsonb(e) as entry, to_jsonb(d) as draft, (select jsonb_agg(to_jsonb(r) order by r.id) from cms.revisions r where r.entry_id = e.id) as revisions
     from cms.entries e join cms.drafts d on d.entry_id = e.id where e.id = $1`,
    [e.id],
  ))[0];
const proof = async (tenant: Tenant, e: Entry) =>
  (await ownerQuery<{ status: string; attempts: number; release_number: number; content_hash: string; updated_at: Date }>('select * from cms.site_entry_proofs where site_id = $1 and entry_id = $2', [tenant.siteId, e.id]))[0]!;
async function shown(e: Entry) {
  const { data, error } = await editor.schema('api').from('publication_status').select(PUBLICATION_STATUS_COLUMNS).eq('entry_id', e.id).single();
  if (error) throw error;
  const row = data as unknown as PublicationStatusRow;
  return { action: row.action, request: row.request_id, label: displayState(row).label };
}
const alerts = (tenant: Tenant) => ownerQuery<{ action: string }>(`select action from cms.audit_log where tenant_id = $1 and action like 'system.alert.%' order by id`, [tenant.id]);

describe('send again', () => {
  it('delivers what is published at once and proves it, and changes nothing of the entry, with its later edits left out', async () => {
    const tenant = await start();
    const e = await publish(tenant, 'Birt');
    await save(e.id, e.version, 'Óbirt');
    const [before, proven, count] = [await content(e), await proof(tenant, e), await releases(tenant)];
    const fetched = tenant.site.hits(page(e));

    const id = await sendAgain(e);
    expect(await request(id)).toMatchObject({ status: 'committed', error: null, number: count + 1, revision_id: (before as { entry: { published_rev_id: string } }).entry.published_rev_id });
    expect(await releases(tenant)).toBe(count + 1);
    expect(tenant.site.hits(page(e))).toBeGreaterThan(fetched);
    expect(await content(e)).toEqual(before);
    expect(Object.values(tenant.site.rendered()!.entries).flat().find((x) => x.id === e.id)!.data).toMatchObject({ title: 'Birt' });
    expect(await shown(e)).toEqual({ action: 'redeliver', request: id, label: t.publish.live });
    // The same content on the site is no new evidence: the proof it had stands, in every column.
    expect(await proof(tenant, e)).toEqual(proven);
    expect(await ownerQuery('select 1 from cms.release_changes c join cms.releases r on r.id = c.release_id where r.tenant_id = $1 and r.number = $2', [tenant.id, count + 1])).toEqual([]);
    expect(await alerts(tenant)).toEqual([]);
  });

  it('a site that misses it is retried as after a publish, and the editor reads so', async () => {
    const tenant = await start();
    const e = await publish(tenant, 'Birt');
    tenant.site.override = (path) => (path === page(e) ? { status: 500, html: '' } : undefined);
    const t0 = Date.now();
    await sendAgain(e, { ...miss, now: () => t0 });
    expect((await shown(e)).label).toBe(t.publish.notConfirmedRetrying);
    tenant.site.override = null;
    await sweep({ ...fast, now: () => t0 + 2 * MINUTE });
    expect((await shown(e)).label).toBe(t.publish.live);
  });

  it('an entry whose proof had run out is proven again, by the sweep and not by the delivery', async () => {
    const tenant = await start();
    tenant.site.override = (path) => (path.startsWith('/vidburdir/') ? { status: 500, html: '' } : undefined);
    const e = await publish(tenant, 'Birt', miss);
    const { release_number, content_hash, status } = await proof(tenant, e);
    expect(status).toBe('pending');
    // As the tenth miss leaves it (2a's own tests make all ten).
    await ownerQuery(`update cms.site_entry_proofs set status = 'unconfirmed', attempts = 10, next_attempt_at = null where site_id = $1 and entry_id = $2`, [tenant.siteId, e.id]);
    tenant.site.override = null;
    await sendAgain(e);
    expect((await shown(e)).label).toBe(t.publish.live);
    expect(await proof(tenant, e)).toMatchObject({ status: 'pending', attempts: 0, release_number, content_hash });
    await sweep(fast);
    // The sweep's proof calls for no second look, so a send again adds nothing to what 2b is judged on.
    expect(await proof(tenant, e)).toMatchObject({ status: 'confirmed', attempts: 1, release_number, content_hash, proven_by: 'sweep', second_due_at: null });
  });

  it('a run that ended before it started the proof over: the sweep does, with the opening', async () => {
    const tenant = await start();
    tenant.site.override = (path) => (path.startsWith('/vidburdir/') ? { status: 500, html: '' } : undefined);
    const e = await publish(tenant, 'Birt', miss);
    await ownerQuery(`update cms.site_entry_proofs set status = 'unconfirmed', attempts = 10, next_attempt_at = null where site_id = $1 and entry_id = $2`, [tenant.siteId, e.id]);
    tenant.site.override = null;
    const real = createAdminClient();
    const killed = new Proxy(real, {
      get: (target, property, receiver) =>
        property === 'rpc'
          ? (fn: string, args: Record<string, unknown>) => (fn === 'worker_prove_again' ? Promise.resolve({ data: null, error: { code: 'XX000', message: 'killed' }, status: 500 }) : target.rpc(fn, args))
          : (Reflect.get(target, property, receiver) as unknown),
    });
    expect((await processRequestById(await askAgain(e))).status).toBe('committed');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await deliverTenant(tenant.id, { ...fast, db: killed as never });
    expect((await proof(tenant, e)).status).toBe('unconfirmed');
    await sweep({ ...fast, now: () => Date.now() + 8 * MINUTE });
    expect(await proof(tenant, e)).toMatchObject({ status: 'confirmed', attempts: 1 });
  });

  it('asked while a build runs: it waits, and the next build carries it', async () => {
    const tenant = await start();
    const e = await publish(tenant, 'Birt');
    const building = await admin<{ id: string }>('worker_begin_release', { p_tenant_id: tenant.id });
    const id = await sendAgain(e);
    expect(await request(id)).toMatchObject({ status: 'committed', number: null });
    expect((await shown(e)).label).toBe(t.publish.inProgress);
    await admin('worker_finish_release', { p_release_id: building.id, p_status: 'failed', p_bundle_path: null, p_error: { code: 'test' }, p_request_ids: null, p_public_assets: null });
    // Dated before that build began (by its five seconds), so it waits for the next attempt, a minute on.
    await sweep(fast);
    expect((await request(id)).number).toBeNull();
    await sweep({ ...fast, now: () => Date.now() + 2 * MINUTE });
    expect((await request(id)).number).not.toBeNull();
    expect((await shown(e)).label).toBe(t.publish.live);
  });

  it('asked twice at once: one request and one release', async () => {
    const tenant = await start();
    const e = await publish(tenant, 'Birt');
    const count = await releases(tenant);
    const asked = await Promise.allSettled([askAgain(e), askAgain(e), askAgain(e)]);
    const ids = asked.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : []));
    expect(ids).toHaveLength(1);
    expect(asked.flatMap((a) => (a.status === 'rejected' ? [(a.reason as Error).message] : []))).toEqual(Array(2).fill('request_redeliver: P0001 in_flight'));
    await Promise.all([processAndDeliver(ids[0]!, fast), processAndDeliver(ids[0]!, fast)]);
    expect(await releases(tenant)).toBe(count + 1);
    expect((await shown(e)).label).toBe(t.publish.live);
  });

  it('while a publish is on its way it is refused, and the publish goes out', async () => {
    const tenant = await start();
    const e = await publish(tenant, 'Fyrra');
    const old = e.version;
    e.version = await save(e.id, e.version, 'Seinna');
    const id = await askPublish(e);
    await expect(askAgain(e, old)).rejects.toThrow('in_flight');
    await processAndDeliver(id, fast);
    expect(await shown(e)).toEqual({ action: 'publish', request: id, label: t.publish.live });
  });

  it('published anew before it commits: superseded, sending nothing, and the publish is what is shown', async () => {
    const tenant = await start();
    const e = await publish(tenant, 'Fyrra');
    const again = await askAgain(e);
    e.version = await save(e.id, e.version, 'Seinna');
    const anew = await askPublish(e);
    await processAndDeliver(anew, fast);
    const count = await releases(tenant);
    await processAndDeliver(again, fast);
    expect(await request(again)).toMatchObject({ status: 'superseded', error: { code: 'superseded', newer_request_id: anew }, revision_id: null, number: null });
    expect(await releases(tenant)).toBe(count);
    expect(await shown(e)).toEqual({ action: 'publish', request: anew, label: t.publish.live });
  });

  it.each(['the withdrawal first', 'the send again first'])('a withdrawal asked after it always wins (%s)', async (order) => {
    const tenant = await start();
    const e = await publish(tenant, 'Birt');
    const again = await askAgain(e);
    const away = await askAway(e);
    for (const id of order === 'the withdrawal first' ? [away, again] : [again, away]) await processAndDeliver(id, fast);
    expect(await request(again)).toMatchObject({ status: 'superseded', number: null });
    expect(await shown(e)).toEqual({ action: 'unpublish', request: away, label: t.publish.removed });
    expect(Object.values(tenant.site.rendered()!.entries).flat().map((x) => x.id)).not.toContain(e.id);
    await expect(askAgain(e)).rejects.toThrow('not_published');
    await sweep(fast);
    expect((await ownerQuery<{ live: boolean }>('select published_rev_id is not null as live from cms.entries where id = $1', [e.id]))[0]!.live).toBe(false);
  });

  it('committed but not yet released when the entry is withdrawn: one release, and the withdrawal is what it proves', async () => {
    const tenant = await start();
    const e = await publish(tenant, 'Birt');
    const again = await askAgain(e);
    expect((await processRequestById(again)).status).toBe('committed');
    const away = await askAway(e);
    await processAndDeliver(away, fast);
    expect((await request(again)).number).toBe((await request(away)).number);
    expect(await shown(e)).toEqual({ action: 'unpublish', request: away, label: t.publish.removed });
    expect(await proof(tenant, e)).toMatchObject({ expect: 'absent', status: 'confirmed' });
  });
  it("asked from the editor's own action („Reyna aftur“), it goes through the worker, is proven, and writes no revision", async () => {
    const tenant = await start();
    const e = await publish(tenant, 'Birt');
    const before = await content(e);
    // As the CMS's own server client: the `api` schema with the editor's session.
    session.current = { auth: editor.auth, from: (table: string) => editor.schema('api').from(table), rpc: (fn: string, args: object) => editor.schema('api').rpc(fn, args) };
    await askedTenSecondsAgo(e.id);
    const answer = await requestRedeliverAction(e.id, e.version);
    if (!('requestId' in answer)) throw new Error(`refused: ${answer.error}`);
    await processAndDeliver(answer.requestId, fast);
    expect(await request(answer.requestId)).toMatchObject({ status: 'committed', error: null });
    expect(await shown(e)).toEqual({ action: 'redeliver', request: answer.requestId, label: t.publish.live });
    expect(await content(e)).toEqual(before);

    // With the switch off the database refuses it, and the action says only that nothing was sent.
    await ownerQuery(`delete from cms.feature_switches where feature = 'send_again' and tenant_id = $1`, [tenant.id]);
    await askedTenSecondsAgo(e.id);
    expect(await requestRedeliverAction(e.id, e.version)).toEqual({ error: 'error' });
  });
});

describe('the code of today with a send again waiting (a rollback, plan section 3.6)', () => {
  // What production's worker does with any request that is not an unpublish: it validates the draft and
  // commits it as a publish, which the database refuses (forbidden), and it leaves the request for the
  // re-claim after five minutes. The claim is in the database, so it ends there for old and new code.
  it('commits nothing, is failed at the claim after its five attempts, raises one alert, and holds back no publish', async () => {
    const tenant = await start();
    const e = await publish(tenant, 'Birt');
    const before = await content(e);
    const count = await releases(tenant);
    const id = await askAgain(e);
    for (let attempt = 1; attempt <= 5; attempt++) {
      expect(await admin('worker_claim_request', { p_request_id: id })).toMatchObject({ status: 'validating', attempts: attempt });
      await expect(admin('worker_commit_publish', { p_request_id: id, p_validated_draft_version: e.version, p_validated_schema_version: 1, p_title: 'Birt', p_sort_at: null })).rejects.toThrow('P0001 forbidden');
      await ownerQuery(`update cms.publish_requests set claimed_at = now() - interval '6 minutes' where id = $1`, [id]);
    }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await sweep(fast);
    await sweep(fast);
    expect(await request(id)).toMatchObject({ status: 'failed', error: { code: 'attempts_exhausted', attempts: 5 }, revision_id: null, number: null });
    expect((await alerts(tenant)).map((a) => a.action)).toEqual(['system.alert.publish_request.failed']);
    expect([await content(e), await releases(tenant)]).toEqual([before, count]);

    e.version = await save(e.id, e.version, 'Nýtt');
    const anew = await askPublish(e);
    await processAndDeliver(anew, fast);
    expect(await shown(e)).toEqual({ action: 'publish', request: anew, label: t.publish.live });
  });
});

describe('locks', () => {
  it('starting proofs over locks them by site and entry', async () => {
    const tenant = await start();
    tenant.site.override = () => ({ status: 500, html: '' }); // none is proven, so each may run out
    const entries = [await publish(tenant, 'A', miss), await publish(tenant, 'B', miss), await publish(tenant, 'C', miss)];
    tenant.site.override = null;
    for (const e of entries) expect((await processRequestById(await askAgain(e))).status).toBe('committed');
    const built = await deliverTenant(tenant.id, fast);
    const [first, ...rest] = entries.map((e) => e.id).sort() as [string, ...string[]];
    const here = `site_id = '${tenant.siteId}'`;
    // The first in key order is the last in the table's own, so that a plan that names no order meets it last.
    const isLast = async () => (await ownerQuery<{ last: boolean }>(`select (select ctid from cms.site_entry_proofs where entry_id = $1 and ${here}) > all (select ctid from cms.site_entry_proofs where entry_id = any($2::uuid[]) and ${here}) as last`, [first, rest]))[0]!.last;
    // An older snapshot held open keeps the space of replaced row versions from being used again
    // (site-proofs.integration.test.ts, moveLast).
    const snapshot = await pgAs('owner');
    try {
      await snapshot.query('set transaction isolation level repeatable read');
      await snapshot.query('select 1 from cms.tenants limit 1');
      for (let i = 0; i < 100 && (i === 0 || !(await isLast())); i++) {
        for (const id of [...rest, first]) await ownerQuery(`update cms.site_entry_proofs set status = 'unconfirmed', updated_at = now() - interval '1 hour' where entry_id = $1 and ${here}`, [id]);
      }
    } finally {
      await closeClient(snapshot);
    }
    expect(await isLast()).toBe(true);

    const whileFirstIsHeld = async (sql: string, args: unknown[]) => {
      const holder = await pgAs('owner');
      const worker = await pgAs('service');
      const other = await pgAs('owner');
      try {
        for (const path of ['indexscan', 'bitmapscan', 'mergejoin', 'nestloop', 'sort']) await worker.query(`set local enable_${path} = off`);
        await holder.query(`select 1 from cms.site_entry_proofs where entry_id = $1 and ${here} for update`, [first]);
        const running = worker.query(sql, args).catch(() => undefined);
        await expectBlocked(worker);
        try {
          await other.query(`select 1 from cms.site_entry_proofs where entry_id = any($1::uuid[]) and ${here} for update nowait`, [rest]);
        } finally {
          await other.query('rollback');
          await holder.query('rollback');
          await running;
        }
      } finally {
        for (const c of [holder, worker, other]) await closeClient(c);
      }
    };
    // The control: the same rows locked in no named order are caught holding a later one.
    await expect(whileFirstIsHeld(`select 1 from cms.site_entry_proofs where entry_id = any($1::uuid[]) and ${here} for no key update`, [[first, ...rest]])).rejects.toThrow('could not obtain lock');
    await whileFirstIsHeld('select api.worker_prove_again($1)', [built.releaseId]);
  });
});
