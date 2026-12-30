// A withdrawal and a publication an editor set a time for (decision 113.1; migrations 20270102100000_timed_withdrawal
// and 20270103100000_timed_publication), against the local stack: the real sweep takes the entry off, or puts it on, a site that renders whatever the tenant's pointer names, with
// nobody signed in, and the mails are read back from the stack's Mailpit. What the database itself refuses, and
// random orders of everything that can happen to one, are in tests/database/153_timed_withdrawal and 156_timed_publication. The switches
// get rows for these tenants alone.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineModule, defineType, text, type ModuleManifest, type SiteEntry } from '@litljomi/cms-schema';
import { mailsTo, sleep } from '../../../../../../tests/integration/src/auth-api.ts';
import { editorClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env, stack } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, closeClient, expectBlocked, ownerQuery, pgAs } from '../../../../../../tests/integration/src/sql.ts';
import { displayState, PUBLICATION_STATUS_COLUMNS, type PublicationStatusRow } from '@/editor/publish/status';
import { t } from '@/i18n/is';
import { modules } from '@/modules/registry';
import { processAndDeliver, sweep } from '../pipeline';
import { startBundleSite, type BundleSite } from './bundle-site';

const fast = { pollMs: 50, timeoutMs: 1_500 };
const miss = { pollMs: 50, timeoutMs: 300 };
const SECRET = 'schedules-secret';
const MINUTE = 60_000;
const ME = PERSONAS.editor_demo;

let editor: SupabaseClient;
const registered: ModuleManifest[] = [];
const tenants: string[] = [];
const sites: BundleSite[] = [];

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  vi.stubEnv('CMS_PUBLIC_URL', stack.cmsUrl);
  vi.stubEnv('CMS_ALERT_SMTP_HOST', '127.0.0.1');
  vi.stubEnv('CMS_ALERT_SMTP_PORT', String(stack.ports.smtp));
  vi.stubEnv('CMS_ALERT_EMAIL_FROM', 'status@test.local');
  vi.stubEnv('CMS_NOTIFY_EMAIL_FROM', 'notifications@test.local');
  vi.stubEnv('CMS_ALERT_EMAIL_TO', `ops-${randomUUID().slice(0, 8)}@test.local`);
  editor = await editorClient('editor_demo');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await ownerQuery(`delete from cms.feature_switches where tenant_id = any($1)`, [tenants]);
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
  const at = (e: SiteEntry, release: { entries(t: string): SiteEntry[] }) => (release.entries(e.type).some((x) => x.id === e.id) ? ('present' as const) : ('absent' as const));
  return defineModule({
    tenant: slug,
    locale: 'is',
    branding: { name: slug },
    types: [defineType({ name: 'event', version: 1, label: 'Viðburður', fields: { title: text({ label: 'Titill', required: true }) }, preview: { title: 'title' }, orderBy: 'title' })],
    structure: [{ type: 'event', label: 'Viðburðir' }],
    site: { event: { path: (e) => `/vidburdir/${e.slug}`, checks: (e, release) => [{ path: `/vidburdir/${e.slug}`, expect: at(e, release) }, { path: '/vidburdir', expect: at(e, release) }] } },
  });
}

type Tenant = { id: string; slug: string; site: BundleSite };
type Entry = { id: string; slug: string; title: string };
async function start(): Promise<Tenant> {
  const slug = `sch-${randomUUID().slice(0, 8)}`;
  const module = moduleFor(slug);
  modules.push(module);
  registered.push(module);
  const id = await admin<string>('admin_create_tenant', { p_slug: slug, p_name: `Vefur ${slug}` });
  tenants.push(id);
  await admin('admin_add_membership', { p_tenant_id: id, p_user_id: ME.id });
  const site = await startBundleSite(module, SECRET);
  sites.push(site);
  await admin('admin_create_site', { p_tenant_id: id, p_base_url: site.origin, p_revalidate_url: `${site.origin}/api/cms/revalidate`, p_preview_url: null, p_webhook_secret: SECRET });
  await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('scheduled_withdrawal', $1), ('scheduled_publishing', $1), ('publish_mail', $1)`, [id]);
  const tenant = { id, slug, site };
  // One entry stays published, so that the list page always answers.
  await publish(tenant);
  return tenant;
}
async function draftOf(tenant: Tenant): Promise<Entry & { version: number }> {
  const slug = `v-${randomUUID().slice(0, 8)}`;
  const title = `Opnun ${slug}`;
  const id = await rpc<string>('create_entry', { p_tenant_id: tenant.id, p_type: 'event', p_slug: slug });
  const version = await rpc<number>('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: { title }, p_schema_version: 1, p_title: title, p_sort_at: null });
  return { id, slug, title, version };
}
async function publish(tenant: Tenant): Promise<Entry> {
  const { version, ...e } = await draftOf(tenant);
  await processAndDeliver(await rpc<string>('request_publish', { p_entry_id: e.id, p_expected_draft_version: version }), fast);
  return e;
}
/** Set to be published in half an hour, as it is. */
const setPublish = (e: { id: string; version: number }) => rpc<string>('schedule_publish', { p_entry_id: e.id, p_expected_version: e.version, p_due_at: inMinutes(30) });
const save = (e: Entry, version: number, title = `${e.title} (2)`) => rpc<number>('save_draft', { p_entry_id: e.id, p_expected_version: version, p_data: { title }, p_schema_version: 1, p_title: title, p_sort_at: null });
const publishes = (e: Entry) => ownerQuery<{ status: string; code: string | null }>(`select status, error ->> 'code' as code from cms.publish_requests where entry_id = $1 and action = 'publish' order by requested_at`, [e.id]);
const inMinutes = (n: number) => new Date(Date.now() + n * MINUTE).toISOString();
const setTime = (e: Entry) => rpc<string>('schedule_unpublish', { p_entry_id: e.id, p_due_at: inMinutes(30) });
/** Half an hour passes for what waits: the database goes by its own clock, which no test can move. */
const comeDue = (e: Entry) => ownerQuery(`update cms.entry_schedules set due_at = due_at - interval '31 minutes', set_at = set_at - interval '31 minutes' where entry_id = $1`, [e.id]);
const waiting = async (e: Entry) => (await ownerQuery('select 1 from cms.entry_schedules where entry_id = $1', [e.id])).length;
const requests = (e: Entry) => ownerQuery<{ status: string; requested_by: string; scheduled: boolean }>(`select status, requested_by, scheduled_for is not null as scheduled from cms.publish_requests where entry_id = $1 and action = 'unpublish' order by requested_at`, [e.id]);
const onSite = async (tenant: Tenant, e: Entry) => (await fetch(`${tenant.site.origin}/vidburdir/${e.slug}`)).status === 200;
async function label(e: Entry): Promise<string> {
  const { data, error } = await editor.schema('api').from('publication_status').select(PUBLICATION_STATUS_COLUMNS).eq('entry_id', e.id).single();
  if (error) throw error;
  return displayState(data as unknown as PublicationStatusRow).label;
}
const mailsAbout = async (e: Entry) => (await mailsTo(ME.email)).filter((m) => m.Text.includes(`„${e.title}“`));

describe('when the time comes', () => {
  it('not a sweep before it, and then one takes the entry off the site, which shows that it is gone', async () => {
    const tenant = await start();
    const e = await publish(tenant);
    await setTime(e);
    await sweep(fast);
    expect(await requests(e)).toEqual([]);
    expect(await onSite(tenant, e)).toBe(true);

    await comeDue(e);
    await sweep(fast);
    expect(await requests(e)).toEqual([{ status: 'committed', requested_by: ME.id, scheduled: true }]);
    expect(await waiting(e)).toBe(0);
    expect(await onSite(tenant, e)).toBe(false);
    expect(await label(e)).toBe(t.publish.removed);

    await sweep(fast);
    expect(await requests(e)).toHaveLength(1);
    expect(await mailsAbout(e)).toEqual([]);
  });

  it('a new publication keeps the time, and the time then takes down what is published by then', async () => {
    const tenant = await start();
    const e = await publish(tenant);
    await setTime(e);
    await rpc('save_draft', { p_entry_id: e.id, p_expected_version: 2, p_data: { title: `${e.title} (2)` }, p_schema_version: 1, p_title: `${e.title} (2)`, p_sort_at: null });
    await processAndDeliver(await rpc<string>('request_publish', { p_entry_id: e.id, p_expected_draft_version: 3 }), fast);
    expect(await waiting(e)).toBe(1);
    await comeDue(e);
    await sweep(fast);
    expect(await onSite(tenant, e)).toBe(false);
  });

  it('set by an editor who has lost access since: refused, the entry stays, and the operator is told', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tenant = await start();
    const e = await publish(tenant);
    await setTime(e);
    await ownerQuery('delete from cms.memberships where tenant_id = $1 and user_id = $2', [tenant.id, ME.id]);
    await comeDue(e);
    await sweep(fast);
    expect(await requests(e)).toEqual([{ status: 'rejected', requested_by: ME.id, scheduled: true }]);
    expect(await onSite(tenant, e)).toBe(true);
    expect(await ownerQuery(`select 1 from cms.audit_log where tenant_id = $1 and action = 'system.alert.publish_request.schedule_rejected'`, [tenant.id])).toHaveLength(1);
    expect(await mailsAbout(e)).toEqual([]);
  });
});

describe('the mail to the editor who set it', () => {
  it('one, an hour after a withdrawal the site has not shown, however often the sweep runs and whatever comes after', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tenant = await start();
    const e = await publish(tenant);
    await setTime(e);
    await comeDue(e);
    // The site keeps answering the entry's page with the entry on it.
    const html = await (await fetch(`${tenant.site.origin}/vidburdir/${e.slug}`)).text();
    tenant.site.override = (path) => (path === `/vidburdir/${e.slug}` ? { status: 200, html } : undefined);
    const t0 = Date.now();
    await sweep({ ...miss, now: () => t0 });
    await sweep({ ...miss, now: () => t0 + 55 * MINUTE });
    await sleep(500);
    expect(await mailsAbout(e)).toEqual([]);

    await sweep({ ...miss, now: () => t0 + 62 * MINUTE });
    for (let i = 0; i < 40 && (await mailsAbout(e)).length === 0; i++) await sleep(250);
    const [mail] = await mailsAbout(e);
    expect(mail!.Subject).toBe('Vefurinn hefur ekki staðfest að færslan sé farin');
    expect(mail!.Text).toContain(`${stack.cmsUrl}/t/${tenant.slug}/event/${e.id}`);

    tenant.site.override = null;
    for (const minutes of [75, 130]) await sweep({ ...fast, now: () => t0 + minutes * MINUTE });
    await sleep(500);
    expect(await mailsAbout(e)).toHaveLength(1);
  });
});

describe('two at once', () => {
  const FIRE = 'select entry_id from api.worker_fire_schedules(200)';
  const CANCEL = 'select api.unschedule_unpublish($1) as cancelled';
  const CHANGE = `select api.schedule_unpublish($1, now() + interval '2 hours') as at`;

  it('a sweep passes by an entry that is being changed, and finds nothing due once it is cancelled', async () => {
    const e = await publish(await start());
    await setTime(e);
    await comeDue(e);
    const [person, worker] = [await pgAs('editor_demo'), await pgAs('service')];
    try {
      expect((await person.query(CANCEL, [e.id])).rows).toEqual([{ cancelled: true }]);
      expect((await worker.query(FIRE)).rows.filter((r) => r.entry_id === e.id)).toEqual([]);
      await worker.query('rollback');
      await person.query('commit');
    } finally {
      await closeClient(person);
      await closeClient(worker);
    }
    await sweep(fast);
    expect(await requests(e)).toEqual([]);
  });

  it('a cancelling that comes while the request is being made waits for it, and then says that nothing was cancelled', async () => {
    const e = await publish(await start());
    await setTime(e);
    await comeDue(e);
    const [person, worker] = [await pgAs('editor_demo'), await pgAs('service')];
    try {
      expect((await worker.query(FIRE)).rows.filter((r) => r.entry_id === e.id)).toHaveLength(1);
      const late = person.query(CANCEL, [e.id]);
      await expectBlocked(person);
      await worker.query('commit');
      expect((await late).rows).toEqual([{ cancelled: false }]);
      await person.query('commit');
    } finally {
      await closeClient(person);
      await closeClient(worker);
    }
    expect((await requests(e)).map((r) => r.status)).toEqual(['pending']);
  });

  it('a new time set while the request is being made goes with the entry when it leaves: nothing waits for an entry that is not there', async () => {
    const tenant = await start();
    const e = await publish(tenant);
    await setTime(e);
    await comeDue(e);
    const [person, worker] = [await pgAs('editor_demo'), await pgAs('service')];
    try {
      await worker.query(FIRE);
      const late = person.query(CHANGE, [e.id]);
      await expectBlocked(person);
      await worker.query('commit');
      await late;
      await person.query('commit');
    } finally {
      await closeClient(person);
      await closeClient(worker);
    }
    expect(await waiting(e)).toBe(1);
    await sweep(fast);
    expect(await onSite(tenant, e)).toBe(false);
    expect(await waiting(e)).toBe(0);
  });
});

describe('a publication that waits', () => {
  it('nothing is published and nothing changes the draft before its time; then one sweep publishes that very draft, and it can be changed again', async () => {
    const tenant = await start();
    const e = await draftOf(tenant);
    await setPublish(e);
    await expect(save(e, e.version)).rejects.toThrow('draft_locked');
    await sweep(fast);
    expect(await publishes(e)).toEqual([]);
    expect(await onSite(tenant, e)).toBe(false);

    await comeDue(e);
    await sweep(fast);
    expect(await publishes(e)).toEqual([{ status: 'committed', code: null }]);
    expect(await waiting(e)).toBe(0);
    expect(await onSite(tenant, e)).toBe(true);
    await expect(save(e, e.version)).resolves.toBe(e.version + 1);
    expect(await mailsAbout(e)).toEqual([]);
  });

  it('cancelled, the draft is open at once and nothing is published', async () => {
    const tenant = await start();
    const e = await draftOf(tenant);
    await setPublish(e);
    await comeDue(e);
    await expect(rpc('unschedule_publish', { p_entry_id: e.id })).resolves.toBe(true);
    await expect(save(e, e.version)).resolves.toBe(e.version + 1);
    await sweep(fast);
    expect(await publishes(e)).toEqual([]);
  });

  it('with a withdrawal after it, both due at once: published first, and gone after the next sweep', async () => {
    const tenant = await start();
    const e = await draftOf(tenant);
    await setPublish(e);
    await rpc('schedule_unpublish', { p_entry_id: e.id, p_due_at: inMinutes(31) });
    await ownerQuery(`update cms.entry_schedules set due_at = due_at - interval '40 minutes', set_at = set_at - interval '40 minutes' where entry_id = $1`, [e.id]);
    await sweep(fast);
    expect(await publishes(e)).toEqual([{ status: 'committed', code: null }]);
    await sweep(fast);
    expect(await waiting(e)).toBe(0);
    expect((await requests(e)).map((r) => r.status)).toEqual(['committed']);
    expect(await onSite(tenant, e)).toBe(false);
  });

  it('more than a day late it is not published: the editor is told why on the entry and by mail, and can change it again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tenant = await start();
    const e = await draftOf(tenant);
    await setPublish(e);
    await ownerQuery(`update cms.entry_schedules set due_at = due_at - interval '26 hours', set_at = set_at - interval '26 hours' where entry_id = $1`, [e.id]);
    await sweep(fast);
    expect(await publishes(e)).toEqual([{ status: 'failed_validation', code: 'schedule_late' }]);
    expect(await onSite(tenant, e)).toBe(false);
    expect(await label(e)).toBe(t.publish.schedule.publish.late);
    await expect(save(e, e.version)).resolves.toBe(e.version + 1);
    await sweep(fast);
    for (let i = 0; i < 40 && (await mailsAbout(e)).length === 0; i++) await sleep(250);
    expect((await mailsAbout(e)).map((m) => m.Subject)).toEqual(['Færslan birtist ekki']);
  });

  it('a save on its way as the time is set waits for it, and is refused', async () => {
    const e = await draftOf(await start());
    const [setter, saver] = [await pgAs('editor_demo'), await pgAs('editor_demo')];
    try {
      await setter.query(`select api.schedule_publish($1, $2, now() + interval '1 hour')`, [e.id, e.version]);
      const late = saver.query('select api.save_draft($1, $2, $3, 1, $4, null)', [e.id, e.version, { title: 'Annað' }, 'Annað']).then(() => 'saved', (error: Error) => error.message);
      await expectBlocked(saver);
      await setter.query('commit');
      expect(await late).toBe('draft_locked');
    } finally {
      await closeClient(setter);
      await closeClient(saver);
    }
  });

  it('and a time set as a save is being made is refused: the version it named is not the draft any more', async () => {
    const e = await draftOf(await start());
    const [setter, saver] = [await pgAs('editor_demo'), await pgAs('editor_demo')];
    try {
      await saver.query('select api.save_draft($1, $2, $3, 1, $4, null)', [e.id, e.version, { title: 'Annað' }, 'Annað']);
      const late = setter.query(`select api.schedule_publish($1, $2, now() + interval '1 hour')`, [e.id, e.version]).then(() => 'set', (error: Error) => error.message);
      await expectBlocked(setter);
      await saver.query('commit');
      expect(await late).toBe('version_conflict');
    } finally {
      await closeClient(setter);
      await closeClient(saver);
    }
    expect(await waiting(e)).toBe(0);
  });
});
