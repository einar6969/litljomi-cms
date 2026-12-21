// Retention by expiry, against the local stack (decision 107; migration 20261220150000_retention_expiry;
// retention.ts, bundles.ts; spec §7.2, §7.4; docs/plans/publishing-architecture.md, stage 3a). The rule
// itself is in the database suite (132_retention_expiry). Here the files are really deleted, and what
// still has to be checked afterwards is checked; and the withdrawal alert is raised without the
// housekeeping listing. As site-proofs.integration.test.ts: a tenant of its own per test, with a module
// registered for the run only, published through the real path to a site that renders whatever the
// tenant's pointer names. The sweeps run at a clock moved forward.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { date, defineModule, defineType, image, text, type LiveCheck, type ModuleManifest, type ReleaseView, type SiteEntry } from '@litljomi/cms-schema';
import { editorClient, publicUrl, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env, stack } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, closeClient, expectBlocked, ownerQuery, pgAs, withTx } from '../../../../../../tests/integration/src/sql.ts';
import { PUBLICATION_STATUS_COLUMNS, displayState, type PublicationStatusRow } from '@/editor/publish/status';
import { t } from '@/i18n/is';
import { modules } from '@/modules/registry';
import { createAdminClient } from '../../admin-client';
import { alert } from '../alerts';
import { deliverTenant } from '../deliver';
import { processAndDeliver, sweep } from '../pipeline';
import { processRequestById } from '../process-request';
import { recordExpiry, removeExpiredReleaseFiles } from '../retention';
import { startBundleSite, type BundleSite } from './bundle-site';
import { entryMarker, html } from './fake-site';
import { TEST_JPEG, TEST_JPEG_METADATA } from './test-image';

const fast = { pollMs: 50, timeoutMs: 1_500 };
/** For checks meant to miss: they poll until the window closes, so it is short. */
const miss = { pollMs: 50, timeoutMs: 300 };
const SECRET = 'retention-expiry-secret';
const MINUTE = 60_000;
/** Options whose clock is `minutes` from now. */
const at = (minutes: number, options: { pollMs: number; timeoutMs: number } = fast) => ({ ...options, now: () => Date.now() + minutes * MINUTE });

let editor: SupabaseClient;
const registered: ModuleManifest[] = [];
const tenants: string[] = [];
const sites: BundleSite[] = [];

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  editor = await editorClient('editor_demo');
  // What earlier files left to delete goes first: a sweep takes 20 releases, and theirs could fill it.
  for (let i = 0; i < 100; i++) {
    const { releaseIds } = await removeExpiredReleaseFiles(createAdminClient(), { now: () => new Date(Date.now() + 24 * 60 * MINUTE) });
    if (releaseIds.length === 0) break;
  }
});
// No switch and no active tenant is left behind: the sweeps of other files are not this one's.
afterEach(async () => {
  vi.restoreAllMocks();
  await ownerQuery('delete from cms.feature_switches where tenant_id = any($1::uuid[])', [tenants]);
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

/**
 * An event has its own page, the list, and /nyjast while it is the newest; one that was the newest in
 * the release before and no longer is must be gone from /nyjast. So the checks of a published event
 * ask for the release before, as a client's module does (LABAK's news, the page an article left).
 */
function moduleFor(slug: string): ModuleManifest {
  const path = (e: SiteEntry) => `/vidburdir/${e.slug}`;
  const newest = (release: ReleaseView | null) => release?.entries('event')[0]?.id;
  return defineModule({
    tenant: slug,
    locale: 'is',
    branding: { name: slug },
    types: [
      defineType({
        name: 'event',
        version: 1,
        label: 'Viðburður',
        fields: { title: text({ label: 'Titill', required: true }), day: date({ label: 'Dagur', required: true }), photo: image({ label: 'Mynd' }) },
        preview: { title: 'title' },
        orderBy: 'day',
      }),
    ],
    structure: [{ type: 'event', label: 'Viðburðir' }],
    site: {
      event: {
        path,
        checks(e, release, previous): LiveCheck[] {
          const expect = release.entries('event').some((x) => x.id === e.id) ? 'present' : 'absent';
          const [now, before] = [newest(release) === e.id, newest(previous) === e.id];
          return [
            { path: path(e), expect },
            { path: '/vidburdir', expect },
            ...(now ? [{ path: '/nyjast', expect: 'present' as const }] : before ? [{ path: '/nyjast', expect: 'absent' as const }] : []),
          ];
        },
      },
    },
  });
}

type Tenant = { id: string; slug: string; module: ModuleManifest };
async function newTenant(): Promise<Tenant> {
  const slug = `re-${randomUUID().slice(0, 8)}`;
  const module = moduleFor(slug);
  modules.push(module);
  registered.push(module);
  const id = await admin<string>('admin_create_tenant', { p_slug: slug, p_name: slug });
  tenants.push(id);
  await admin('admin_add_membership', { p_tenant_id: id, p_user_id: PERSONAS.editor_demo.id });
  return { id, slug, module };
}
async function connect(tenant: Tenant): Promise<{ site: BundleSite; siteId: string }> {
  const site = await startBundleSite(tenant.module, SECRET);
  sites.push(site);
  const siteId = await admin<string>('admin_create_site', {
    p_tenant_id: tenant.id, p_base_url: site.origin, p_revalidate_url: `${site.origin}/api/cms/revalidate`, p_preview_url: null, p_webhook_secret: SECRET,
  });
  return { site, siteId };
}
async function withSite(...switches: string[]) {
  const tenant = await newTenant();
  for (const feature of switches) await turnOn(tenant, feature);
  return { tenant, ...(await connect(tenant)) };
}
/** The one statement of an activation, on the local stack. */
const turnOn = (tenant: Tenant, feature: string) => ownerQuery('insert into cms.feature_switches (feature, tenant_id) values ($1, $2)', [feature, tenant.id]);

type Entry = { id: string; slug: string; version: number };
type Options = Parameters<typeof processAndDeliver>[1];
const save = (id: string, version: number, data: Record<string, unknown>) =>
  rpc<number>('save_draft', { p_entry_id: id, p_expected_version: version, p_data: data, p_schema_version: 1, p_title: null, p_sort_at: data.day });
async function draft(tenant: Tenant, data: Record<string, unknown>): Promise<Entry> {
  const slug = `v-${randomUUID().slice(0, 8)}`;
  const id = await rpc<string>('create_entry', { p_tenant_id: tenant.id, p_type: 'event', p_slug: slug });
  return { id, slug, version: await save(id, 1, data) };
}
const request = (e: Entry) => rpc<string>('request_publish', { p_entry_id: e.id, p_expected_draft_version: e.version });
async function publish(tenant: Tenant, data: Record<string, unknown>, options: Options = fast): Promise<Entry> {
  const e = await draft(tenant, data);
  await processAndDeliver(await request(e), options);
  return e;
}
async function republish(e: Entry, data: Record<string, unknown>, options: Options = fast) {
  e.version = await save(e.id, e.version, data);
  await processAndDeliver(await request(e), options);
}
const unpublish = async (e: Entry, options: Options = fast) => processAndDeliver(await rpc<string>('request_unpublish', { p_entry_id: e.id }), options);
const event = (title: string, day: string, photo?: string) => ({ title, day, ...(photo ? { photo: { _ref: photo, _kind: 'asset', alt: 'Mynd' } } : {}) });

async function photo(tenant: Tenant): Promise<string> {
  const id = randomUUID();
  const path = `${tenant.id}/${id}/mynd.jpg`;
  const { error } = await editor.storage.from('media-private').upload(path, TEST_JPEG, { contentType: 'image/jpeg' });
  if (error) throw error;
  await rpc('register_asset', { p_asset_id: id, p_tenant_id: tenant.id, p_original_path: path, p_filename: 'mynd.jpg', ...TEST_JPEG_METADATA });
  return id;
}

/** Whether a public object answers; the local Storage API's answer for a missing one is a 400 that says so. */
async function isPublic(bucket: 'delivery' | 'media-public', path: string): Promise<boolean> {
  const res = await fetch(publicUrl(bucket, path), { cache: 'no-store' });
  const body = await res.text();
  if (res.status === 200) return true;
  expect([res.status, (JSON.parse(body) as { code?: string }).code]).toEqual([400, 'NoSuchKey']);
  return false;
}
const bundleOf = (tenant: Tenant, number: number) => isPublic('delivery', `${tenant.slug}/releases/${number}.json`);
const fileOf = (tenant: Tenant, id: string) => isPublic('media-public', `${tenant.slug}/${id}/mynd.jpg`);

type Release = { id: string; number: number; status: string; cleaned: boolean; kept_entries: Record<string, unknown[]> | null };
const releases = (tenant: Tenant) =>
  ownerQuery<Release>('select id, number, status, cleaned_at is not null as cleaned, kept_entries from cms.releases where tenant_id = $1 order by number', [tenant.id]);
const latest = async (tenant: Tenant) => (await releases(tenant)).filter((r) => r.status === 'delivered').at(-1)!;
const delivery = async (releaseId: string, siteId: string) =>
  (await ownerQuery<{ live_status: string; last_error: Record<string, unknown> | null }>('select live_status, last_error from cms.site_deliveries where release_id = $1 and site_id = $2', [releaseId, siteId]))[0];
const alerts = async (tenant: Tenant, name: string) =>
  (await ownerQuery<{ details: { releaseId: string; siteId: string } }>('select details from cms.audit_log where tenant_id = $1 and action = $2 order by at', [tenant.id, `system.alert.${name}`])).map((r) => [r.details.releaseId, r.details.siteId]);
/** What the editor reads for the entry. */
async function word(entryId: string): Promise<string> {
  const { data, error } = await editor.schema('api').from('publication_status').select(PUBLICATION_STATUS_COLUMNS).eq('entry_id', entryId).single();
  if (error) throw new Error(error.message);
  return displayState(data as unknown as PublicationStatusRow).label;
}
/** The site answers this page with an error. */
const failing = (site: BundleSite, ...pages: string[]) => {
  site.override = (path) => (pages.includes(path) ? { status: 500, html: '' } : undefined);
};

describe('a replaced release leaves public storage by itself', () => {
  it('an hour after the next one, with no further release and only the files nothing public refers to', async () => {
    const { tenant } = await withSite('retention_expiry', 'housekeeping_off');
    const [gone, shared] = [await photo(tenant), await photo(tenant)];
    const e = await publish(tenant, event('Með mynd', '2026-02-01', gone));
    await publish(tenant, event('Deilir mynd', '2026-01-01', shared));
    const before = await latest(tenant);
    await republish(e, event('Með hinni myndinni', '2026-02-01', shared));
    const current = await latest(tenant);
    expect([await fileOf(tenant, gone), await fileOf(tenant, shared)]).toEqual([true, true]);

    await sweep(at(59));
    expect([await bundleOf(tenant, before.number), await fileOf(tenant, gone)]).toEqual([true, true]);
    await sweep(at(61));
    expect([await bundleOf(tenant, before.number), await fileOf(tenant, gone)]).toEqual([false, false]);
    expect([await bundleOf(tenant, current.number), await fileOf(tenant, shared)]).toEqual([true, true]);
    expect((await latest(tenant)).number).toBe(current.number);
    // What checks may still ask of it: ids, slugs and dates, and nothing of its content.
    const [first, previous, last] = await releases(tenant);
    expect([first!.cleaned, previous!.cleaned, last!.cleaned]).toEqual([true, true, false]);
    expect(previous!.kept_entries!.event).toEqual(expect.arrayContaining([{ id: e.id, slug: e.slug, sortAt: expect.any(String) as unknown }]));
    expect(JSON.stringify(previous!.kept_entries)).not.toContain('Með mynd');
    expect([first!.kept_entries, last!.kept_entries]).toEqual([null, null]);
    expect(await alerts(tenant, 'release.expired_unsettled')).toEqual([]);

    // The file comes back with the next publish that uses it.
    await publish(tenant, event('Aftur', '2026-01-02', gone));
    expect(await fileOf(tenant, gone)).toBe(true);
  });

  it('not without the switch: it is recorded once, logged once, and stays', async () => {
    const { tenant } = await withSite();
    const picture = await photo(tenant);
    const e = await publish(tenant, event('Með mynd', '2026-01-01', picture));
    await republish(e, event('Án myndar', '2026-01-01'));
    const [first, second] = await releases(tenant);
    const logged = vi.spyOn(console, 'info');
    const clock = new Date(Date.now() + 61 * MINUTE).toISOString();
    await recordExpiry(createAdminClient(), clock);
    await recordExpiry(createAdminClient(), new Date(Date.now() + 62 * MINUTE).toISOString());
    const lines = logged.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[cms-worker] retention: due by expiry') && l.includes(first!.id));
    expect(lines).toHaveLength(1);
    expect(
      await ownerQuery(
        `select e.release_id, e.release_number, e.successor_number, e.successor_delivered_at = r.delivered_at as successor, e.named_at, e.reason, e.unsettled_site_ids, e.asset_ids
         from cms.release_expiries e join cms.releases r on r.id = $2 where e.tenant_id = $1`,
        [tenant.id, second!.id],
      ),
    ).toEqual([{ release_id: first!.id, release_number: 1, successor_number: 2, successor: true, named_at: new Date(clock), reason: 'settled', unsettled_site_ids: [], asset_ids: [picture] }]);
    await removeExpiredReleaseFiles(createAdminClient(), { now: () => new Date(Date.now() + 24 * 60 * MINUTE) });
    expect((await releases(tenant)).map((r) => r.cleaned)).toEqual([false, false]);
    expect([await bundleOf(tenant, 1), await fileOf(tenant, picture)]).toEqual([true, true]);
  });

  it('at two hours without a site that never confirmed, with one alert', async () => {
    const { tenant, site, siteId } = await withSite('retention_expiry');
    await publish(tenant, event('Einn', '2026-01-01'));
    const before = await latest(tenant);
    failing(site, '/vidburdir');
    await publish(tenant, event('Tveir', '2026-01-02'), miss);
    await sweep(at(119, miss));
    expect(await bundleOf(tenant, before.number)).toBe(true);
    await sweep(at(121, miss));
    expect(await bundleOf(tenant, before.number)).toBe(false);
    await sweep(at(122, miss));
    expect(await alerts(tenant, 'release.expired_unsettled')).toEqual([[before.id, siteId]]);
  });
});

// Einar, 2026-12-21: one expiry alert per site per outage, every alert and every release's mark still
// recorded (migration 20261221120000_expiry_alert_per_outage; alert-email.ts, incidentOf). An outage of a
// site begins after the last release it confirmed. The alert is raised and recorded for every release and
// site, as before; its email goes out once per site and outage, through the email's once-per-incident claim,
// so these tests send email (to the stack's Mailpit) and count the claims.
describe('one expiry email per site and outage', () => {
  const EMAIL_ENV = ['CMS_ALERT_SMTP_HOST', 'CMS_ALERT_SMTP_PORT', 'CMS_ALERT_EMAIL_FROM', 'CMS_ALERT_EMAIL_TO'] as const;
  beforeAll(() => {
    Object.assign(process.env, {
      CMS_ALERT_SMTP_HOST: '127.0.0.1',
      CMS_ALERT_SMTP_PORT: String(stack.ports.smtp),
      CMS_ALERT_EMAIL_FROM: 'cms@test.local',
      CMS_ALERT_EMAIL_TO: 'admin@test.local',
    });
  });
  afterAll(() => {
    for (const name of EMAIL_ENV) delete process.env[name];
  });

  /** The sites each of the tenant's releases is marked for, by number. */
  const marks = async (tenant: Tenant) =>
    Object.fromEntries(
      (await ownerQuery<{ number: number; sites: string[] | null }>('select number, expiry_alerted_sites as sites from cms.releases where tenant_id = $1 order by number', [tenant.id]))
        .filter((r) => r.sites !== null)
        .map((r) => [r.number, r.sites]),
    );
  /** The site of every expiry alert recorded (one per release and site). */
  const sitesAlerted = async (tenant: Tenant) => (await alerts(tenant, 'release.expired_unsettled')).map(([, siteId]) => siteId);
  /** The site of every expiry email sent (one claimed incident each). */
  const sitesEmailed = async (tenant: Tenant) =>
    (await ownerQuery<{ site: string }>(
      `select split_part(details ->> 'incident', ':', 2) as site from cms.audit_log
       where tenant_id = $1 and action = 'system.alert_email' and details ->> 'event' = 'release.expired_unsettled' order by at, id`,
      [tenant.id],
    )).map((r) => r.site);
  /** A tenant whose first release its site confirmed, then `down` more releases while the site's list fails. */
  async function downFor(down: number, sitesCount = 1) {
    const { tenant, site, siteId } = await withSite('retention_expiry', 'housekeeping_off');
    const more = [];
    for (let i = 1; i < sitesCount; i++) more.push(await connect(tenant));
    const all = [{ site, siteId }, ...more];
    await publish(tenant, event('Staðfest', '2026-01-01'));
    for (const s of all) failing(s.site, '/vidburdir');
    for (let i = 0; i < down; i++) await publish(tenant, event(`Niðri ${i}`, `2026-01-0${i + 2}`), miss);
    return { tenant, all };
  }

  it('three releases deleted at the deadline for one site that is down: three alerts and marks, one email', async () => {
    const { tenant, all } = await downFor(3);
    const { siteId } = all[0]!;
    await sweep(at(121, miss));
    expect(await marks(tenant)).toEqual({ 1: [siteId], 2: [siteId], 3: [siteId] });
    expect(await sitesAlerted(tenant)).toEqual([siteId, siteId, siteId]);
    expect(await sitesEmailed(tenant)).toEqual([siteId]);
  });

  it('the site confirms a newer release and goes down again: one more email', async () => {
    const { tenant, all } = await downFor(2);
    const { site, siteId } = all[0]!;
    await sweep(at(121, miss));
    expect(await sitesEmailed(tenant)).toEqual([siteId]);
    site.override = null;
    await publish(tenant, event('Aftur uppi', '2026-01-10'));
    failing(site, '/vidburdir');
    await publish(tenant, event('Aftur niðri', '2026-01-11'), miss);
    await publish(tenant, event('Enn niðri', '2026-01-12'), miss);
    await sweep(at(121, miss));
    // 3 went when 4 was confirmed (settled, no mark); 4 and 5 at the deadline, in the second outage.
    expect(await marks(tenant)).toEqual({ 1: [siteId], 2: [siteId], 4: [siteId], 5: [siteId] });
    expect(await sitesAlerted(tenant)).toHaveLength(4);
    expect(await sitesEmailed(tenant)).toEqual([siteId, siteId]);
  });

  it('two sites down: one email each', async () => {
    const { tenant, all } = await downFor(3, 2);
    await sweep(at(121, miss));
    const both = all.map((s) => s.siteId).sort();
    expect(await marks(tenant)).toEqual({ 1: both, 2: both, 3: both });
    expect(await sitesAlerted(tenant)).toHaveLength(6);
    expect((await sitesEmailed(tenant)).sort()).toEqual(both);
  });

  it('a site emailed for on a release already cleaned is not emailed for again in the same outage', async () => {
    const { tenant, all } = await downFor(1);
    const { siteId } = all[0]!;
    await sweep(at(121, miss));
    expect((await releases(tenant)).map((r) => r.cleaned)).toEqual([true, false]);
    expect(await sitesEmailed(tenant)).toEqual([siteId]);
    await publish(tenant, event('Enn niðri', '2026-01-03'), miss);
    await sweep(at(121, miss));
    expect((await releases(tenant)).map((r) => r.cleaned)).toEqual([true, true, false]);
    expect(await marks(tenant)).toEqual({ 1: [siteId], 2: [siteId] });
    expect(await sitesAlerted(tenant)).toEqual([siteId, siteId]);
    expect(await sitesEmailed(tenant)).toEqual([siteId]);
  });

  it('two alerts of one outage at once (two sweeps): one email', async () => {
    const { tenant, all } = await downFor(2);
    const { siteId } = all[0]!;
    const [first, second] = await releases(tenant);
    const [{ release_id: outage }] = await withTx('service', async (c) =>
      (await c.query<{ release_id: string }>('select release_id from api.worker_sites_last_confirmed($1::uuid[])', [[siteId]])).rows,
    ) as [{ release_id: string }];
    expect(outage).toBe(first!.id);
    await Promise.all([first!, second!].map((r) => alert('release.expired_unsettled', { tenantId: tenant.id, releaseId: r.id, number: r.number, siteId, outage })));
    expect(await sitesAlerted(tenant)).toEqual([siteId, siteId]);
    expect(await sitesEmailed(tenant)).toEqual([siteId]);
  });

  it('a worker that stops between the alert and the mark: the claim taken again alerts again, marks, and sends no second email', async () => {
    const { tenant, all } = await downFor(1);
    const { siteId } = all[0]!;
    const [first] = await releases(tenant);
    // What the stopped worker did: the claim, and the alert, and nothing more.
    const claimed = await withTx('service', async (c) => {
      const { rows } = await c.query<{ release_id: string; tenant_id: string; unsettled_site_ids: string[] | null }>(
        `select release_id, tenant_id, unsettled_site_ids from api.worker_claim_release_cleanup_v2(now() + interval '121 minutes', 100) where asset_id is null`,
      );
      // Other files' and tests' releases it took are given back at once, as a sweep would delete them.
      const others = rows.filter((r) => r.tenant_id !== tenant.id).map((r) => r.release_id);
      if (others.length > 0) await c.query('select api.worker_finish_release_cleanup($1::uuid[], false)', [others]);
      return rows.filter((r) => r.tenant_id === tenant.id).map(({ release_id, unsettled_site_ids }) => ({ release_id, unsettled_site_ids }));
    });
    expect(claimed).toEqual([{ release_id: first!.id, unsettled_site_ids: [siteId] }]);
    await alert('release.expired_unsettled', { tenantId: tenant.id, releaseId: first!.id, number: 1, siteId, outage: first!.id });
    expect([await sitesAlerted(tenant), await sitesEmailed(tenant), await marks(tenant)]).toEqual([[siteId], [siteId], {}]);
    // Seven minutes on, the claim is taken again.
    await ownerQuery(`update cms.releases set cleanup_claimed_at = cleanup_claimed_at - interval '8 minutes' where id = $1`, [first!.id]);
    await sweep(at(121, miss));
    expect((await releases(tenant)).map((r) => r.cleaned)).toEqual([true, false]);
    expect(await marks(tenant)).toEqual({ 1: [siteId] });
    expect(await sitesAlerted(tenant)).toEqual([siteId, siteId]);
    expect(await sitesEmailed(tenant)).toEqual([siteId]);
  });

  // The restore's path B (operations section 7): once retention by expiry is back (step 9.7), each tenant's
  // releases from before the restore go at their deadline while its site is still held: one email per site.
  it('after a restore, the releases of several tenants deleted at their deadline: one email per site', async () => {
    const one = await downFor(2);
    const two = await downFor(2);
    await sweep(at(121, miss));
    for (const { tenant, all } of [one, two]) {
      expect(await marks(tenant)).toEqual({ 1: [all[0]!.siteId], 2: [all[0]!.siteId] });
      expect(await sitesEmailed(tenant)).toEqual([all[0]!.siteId]);
    }
  });
});

describe('what is checked after the bundle is gone', () => {
  /** `e` was the newest and is republished as the older of two, on a site that still shows it as the newest. */
  async function movedAndUnconfirmed() {
    const { tenant, site, siteId } = await withSite('retention_expiry');
    await publish(tenant, event('Stendur', '2026-01-05'));
    const e = await publish(tenant, event('Nýjastur', '2026-01-09'));
    const before = await latest(tenant);
    const old = html('', entryMarker(e.id, 'old'));
    site.override = (path) => (path === '/nyjast' ? { status: 200, html: old } : undefined);
    await republish(e, event('Nýjastur', '2026-01-01'), miss);
    const release = await latest(tenant);
    expect((await delivery(release.id, siteId))!.live_status).toBe('not_confirmed');
    await sweep(at(121, miss));
    expect(await bundleOf(tenant, before.number)).toBe(false);
    return { tenant, site, siteId, e, release, before };
  }

  it('a published entry: the page it left is still checked, and the retry confirms it once that is right', async () => {
    const { tenant, site, siteId, release } = await movedAndUnconfirmed();
    await sweep(at(180, miss));
    const still = await delivery(release.id, siteId);
    expect([still!.live_status, (still!.last_error!.failures as Array<{ path: string }>).map((f) => f.path)]).toEqual(['not_confirmed', ['/nyjast']]);
    site.override = null;
    await sweep(at(300));
    expect((await delivery(release.id, siteId))!.live_status).toBe('ok');
    expect((await latest(tenant)).id).toBe(release.id);
  });

  it('with nothing kept, it is never confirmed without the check that needs it', async () => {
    const { site, siteId, release, before } = await movedAndUnconfirmed();
    await ownerQuery('update cms.releases set kept_entries = null where id = $1', [before.id]);
    site.override = null;
    await sweep(at(300, miss));
    const row = await delivery(release.id, siteId);
    expect([row!.live_status, (row!.last_error!.failures as Array<{ reason: string }>).map((f) => f.reason)]).toEqual(['not_confirmed', ['checks_failed']]);
  });

  /** `e` is withdrawn on a site whose page for it fails, and the release that held it is deleted. */
  async function withdrawnAndUnconfirmed() {
    const { tenant, site, siteId } = await withSite('retention_expiry', 'housekeeping_off');
    await publish(tenant, event('Stendur', '2026-01-05'));
    const e = await publish(tenant, event('Fer', '2026-01-01'));
    const before = await latest(tenant);
    failing(site, `/vidburdir/${e.slug}`);
    await unpublish(e, miss);
    const release = await latest(tenant);
    return { tenant, site, siteId, e, release, before };
  }

  it.each(['kept', 'stored'] as const)('a withdrawal, by what was %s: not while it misses, and then confirmed', async (by) => {
    const { tenant, site, siteId, e, release, before } = await withdrawnAndUnconfirmed();
    await sweep(at(121, miss));
    expect(await bundleOf(tenant, before.number)).toBe(false);
    if (by === 'stored') await ownerQuery('update cms.releases set kept_entries = null where id = $1', [before.id]);
    await sweep(at(180, miss));
    expect(await delivery(release.id, siteId)).toMatchObject({
      live_status: 'not_confirmed',
      last_error: { withdrawals: [{ entryId: e.id, checks: [{ path: `/vidburdir/${e.slug}`, expect: 'absent' }, { path: '/vidburdir', expect: 'absent' }], ownPath: `/vidburdir/${e.slug}` }] },
    });
    site.override = null;
    await sweep(at(300));
    expect((await delivery(release.id, siteId))!.live_status).toBe('ok');
    expect(await word(e.id)).toBe(t.publish.removed);
  });

  it('a withdrawal of a release since superseded', async () => {
    const { tenant, site, siteId, e, release, before } = await withdrawnAndUnconfirmed();
    await publish(tenant, event('Nýr', '2026-01-03'));
    await sweep(at(121, miss));
    expect([await bundleOf(tenant, before.number), await bundleOf(tenant, release.number)]).toEqual([false, false]);
    expect((await delivery(release.id, siteId))!.live_status).toBe('not_confirmed');
    site.override = null;
    await sweep(at(240));
    expect((await delivery(release.id, siteId))!.live_status).toBe('ok');
    expect(await word(e.id)).toBe(t.publish.removed);
  });

  it('an entry published before its site, and a proof the sweep makes', async () => {
    const tenant = await newTenant();
    await turnOn(tenant, 'retention_expiry');
    const early = await publish(tenant, event('Á undan vefnum', '2026-01-01'));
    await publish(tenant, event('Líka', '2026-01-05'));
    const { site, siteId } = await connect(tenant);
    // Both were newest in their time, so both proofs ask for the release before.
    await ownerQuery(`update cms.releases set delivered_at = delivered_at - interval '130 minutes' where tenant_id = $1`, [tenant.id]);
    await removeExpiredReleaseFiles(createAdminClient());
    expect(await bundleOf(tenant, 1)).toBe(false);
    await sweep(fast); // the latest release reaches the site
    await sweep(fast); // and then the entries before it are checked
    expect(await ownerQuery('select status from cms.site_entry_checks where site_id = $1 and entry_id = $2', [siteId, early.id])).toEqual([{ status: 'confirmed' }]);

    // A caption changes an entry nobody published: its proof misses, and is made after the deletion.
    const picture = await photo(tenant);
    const shown = await publish(tenant, event('Með mynd', '2026-01-03', picture));
    await rpc('update_asset_text', { p_asset_id: picture, p_default_alt: null, p_caption: 'Nýr texti', p_credit: null });
    expect((await deliverTenant(tenant.id, fast)).status).toBe('delivered');
    const number = (await latest(tenant)).number;
    failing(site, `/vidburdir/${shown.slug}`);
    await sweep(at(121, miss));
    expect(await bundleOf(tenant, number - 1)).toBe(false);
    const proof = async () => (await ownerQuery<{ status: string; release_number: number }>('select status, release_number from cms.site_entry_proofs where site_id = $1 and entry_id = $2', [siteId, shown.id]))[0];
    expect(await proof()).toEqual({ status: 'pending', release_number: number });
    site.override = null;
    await sweep(at(130));
    expect(await proof()).toEqual({ status: 'confirmed', release_number: number });
  });
});

describe('a claim and other work at the same moment', () => {
  it('waits for a build that is recording its files, and leaves what it recorded', async () => {
    const { tenant } = await withSite('retention_expiry', 'housekeeping_off');
    const picture = await photo(tenant);
    const e = await publish(tenant, event('Með mynd', '2026-02-01', picture));
    await republish(e, event('Án myndar', '2026-02-01'));
    const building = await withTx('service', async (c) => (await c.query<{ id: string }>('select id from api.worker_begin_release($1)', [tenant.id])).rows[0]!.id);

    const builder = await pgAs('service');
    const sweeper = await pgAs('service');
    try {
      await builder.query('select * from api.worker_record_release_media($1, $2::uuid[])', [building, [picture]]); // tx open
      const claiming = sweeper.query<{ release_number: number; asset_id: string | null }>(`select * from api.worker_claim_release_cleanup_v2(now() + interval '61 minutes', 100) where tenant_id = $1`, [tenant.id]);
      await expectBlocked(sweeper);
      await builder.query('commit');
      expect((await claiming).rows.map((r) => [r.release_number, r.asset_id])).toEqual([[1, null]]);
      await sweeper.query('commit');
    } finally {
      await closeClient(builder);
      await closeClient(sweeper);
    }
    expect(await ownerQuery('select public_path is not null as public from cms.assets where id = $1', [picture])).toEqual([{ public: true }]);
    await ownerQuery(`update cms.releases set status = 'failed', next_attempt_at = null where id = $1`, [building]);
  });

  // A build that begins during the claim: the claim waits for it to have begun, and it is then told that
  // the file is being deleted, so it copies it again. Without the tenant's lock it recorded the file
  // unseen, and the file was deleted under its release (the review of #244).
  it('waits for a beginning build, which is then told that the file is being deleted', async () => {
    const { tenant } = await withSite('retention_expiry', 'housekeeping_off');
    const picture = await photo(tenant);
    const e = await publish(tenant, event('Með mynd', '2026-02-01', picture));
    await republish(e, event('Án myndar', '2026-02-01'));
    const builder = await pgAs('service');
    const recorder = await pgAs('service');
    const sweeper = await pgAs('service');
    try {
      const building = (await builder.query<{ id: string }>('select id from api.worker_begin_release($1)', [tenant.id])).rows[0]!.id; // tx open
      const claiming = sweeper.query<{ asset_id: string | null }>(`select * from api.worker_claim_release_cleanup_v2(now() + interval '61 minutes', 100) where tenant_id = $1`, [tenant.id]);
      await expectBlocked(sweeper); // on the tenant
      await builder.query('commit');
      expect((await claiming).rows.map((r) => r.asset_id)).toContain(picture);

      const recording = recorder.query<{ copy: boolean; deleting: boolean }>('select copy, deleting from api.worker_record_release_media($1, $2::uuid[])', [building, [picture]]);
      await expectBlocked(recorder); // on its release, which the claim holds
      await sweeper.query('commit');
      expect((await recording).rows).toEqual([{ copy: true, deleting: true }]);
      await recorder.query('commit');
      await ownerQuery(`update cms.releases set status = 'failed', next_attempt_at = null where id = $1`, [building]);
    } finally {
      for (const c of [builder, recorder, sweeper]) await closeClient(c);
    }
  });

  // The claim has chosen a file and waits for its lock; a build begins meanwhile, records the file, and
  // is told that it is public and that nobody deletes it.
  it('leaves a file that a build begun while it waited has recorded', async () => {
    const { tenant } = await withSite('retention_expiry', 'housekeeping_off');
    const [back, gone] = [await photo(tenant), await photo(tenant)];
    const e = await publish(tenant, event('Með mynd', '2026-02-01', back));
    const other = await publish(tenant, event('Önnur', '2026-02-02', gone));
    await republish(e, event('Án myndar', '2026-02-01'));
    await republish(other, event('Önnur án', '2026-02-02'));
    const claimSql = `select release_number, asset_id from api.worker_claim_release_cleanup_v2(now() + interval '61 minutes', 100) where tenant_id = $1`;

    const holder = await pgAs('owner');
    const sweeper = await pgAs('service');
    let building: string;
    try {
      await holder.query('select 1 from cms.assets where id = $1 for share', [back]); // as a commit holds it
      const claiming = sweeper.query<{ release_number: number; asset_id: string | null }>(claimSql, [tenant.id]);
      await expectBlocked(sweeper);
      building = await withTx('service', async (c) => (await c.query<{ id: string }>('select id from api.worker_begin_release($1)', [tenant.id])).rows[0]!.id);
      const told = await withTx('service', async (c) => (await c.query('select copy, deleting from api.worker_record_release_media($1, $2::uuid[])', [building, [back]])).rows);
      expect(told).toEqual([{ copy: false, deleting: false }]);
      // A second sweep's claim waits for nobody.
      expect(await withTx('service', async (c) => (await c.query(claimSql, [tenant.id])).rows)).toEqual([]);
      await holder.query('commit');
      const { rows } = await claiming;
      await sweeper.query('commit');
      expect([...new Set(rows.map((r) => r.release_number))]).toEqual([1, 2, 3]);
      const files = rows.map((r) => r.asset_id).filter((id) => id !== null);
      expect(files).toContain(gone);
      expect(files).not.toContain(back);
    } finally {
      await closeClient(holder);
      await closeClient(sweeper);
    }
    expect(await ownerQuery('select id, public_path is not null as public from cms.assets where id = any($1::uuid[]) order by public_path nulls last', [[back, gone]])).toEqual([
      { id: back, public: true },
      { id: gone, public: false },
    ]);
    // And one that records after the claim is told to wait, and then to copy.
    const late = await withTx('service', async (c) => (await c.query('select copy, deleting from api.worker_record_release_media($1, $2::uuid[])', [building, [gone]])).rows);
    expect(late).toEqual([{ copy: true, deleting: true }]);
    await ownerQuery(`update cms.releases set status = 'failed', next_attempt_at = null where id = $1`, [building]);
  });

  // As the settling (#241): a commit, the trash and a purge lock a tenant's files in id order.
  it('locks the files in id order, so it never holds a later one while it waits for an earlier', async () => {
    const { tenant } = await withSite('retention_expiry', 'housekeeping_off');
    const files = [await photo(tenant), await photo(tenant), await photo(tenant)].sort();
    const entries = [];
    for (const [i, id] of files.entries()) entries.push(await publish(tenant, event(`Mynd ${i}`, `2026-01-0${i + 1}`, id)));
    for (const [i, e] of entries.entries()) {
      e.version = await save(e.id, e.version, event('Án myndar', `2026-01-0${i + 1}`));
      expect((await processRequestById(await request(e))).status).toBe('committed');
    }
    expect((await deliverTenant(tenant.id, fast)).status).toBe('delivered');
    const [first, ...rest] = files as [string, ...string[]];
    // The first file last in the table's own order, and a session that may only read that order.
    const isLast = async () =>
      (await ownerQuery<{ last: boolean }>('select (select ctid from cms.assets where id = $1) > all (select ctid from cms.assets where id = any($2::uuid[])) as last', [first, rest]))[0]!.last;
    const snapshot = await pgAs('owner');
    try {
      await snapshot.query('set transaction isolation level repeatable read');
      await snapshot.query('select 1 from cms.tenants limit 1');
      for (let i = 0; i < 200 && !(await isLast()); i++) {
        for (const id of [...rest, first]) await ownerQuery('update cms.assets set public_path = public_path where id = $1', [id]);
      }
    } finally {
      await closeClient(snapshot);
    }
    expect(await isLast()).toBe(true);

    /** Blocks `sql` on the first file, and requires the later ones to be free meanwhile. */
    const whileBlocked = async (sql: string, args: unknown[]) => {
      const [holder, worker, other] = [await pgAs('owner'), await pgAs('service'), await pgAs('owner')];
      for (const path of ['indexscan', 'bitmapscan', 'nestloop', 'mergejoin']) await worker.query(`set local enable_${path} = off`);
      try {
        await holder.query('select 1 from cms.assets where id = $1 for share', [first]);
        const running = worker.query(sql, args);
        await expectBlocked(worker);
        try {
          await other.query('select 1 from cms.assets where id = any($1::uuid[]) for share nowait', [rest]);
        } finally {
          await other.query('rollback');
          await holder.query('rollback');
          await running;
        }
      } finally {
        for (const c of [holder, worker, other]) await closeClient(c); // rolled back
      }
    };
    // The control: the same rows written in no order are caught holding a later one.
    await expect(whileBlocked('update cms.assets set public_path = null where id = any($1::uuid[])', [files])).rejects.toThrow('could not obtain lock');
    await whileBlocked(`select * from api.worker_claim_release_cleanup_v2(now() + interval '61 minutes', 100)`, []);
  });
});

// §7.4: a site unconfirmed an hour after a withdrawing release. Until decision 107 only the housekeeping
// listing raised the alert while that release was the latest.
describe('the alert of an unconfirmed withdrawal, whatever the switches', () => {
  async function unconfirmed(...switches: string[]) {
    const { tenant, site, siteId } = await withSite(...switches);
    await publish(tenant, event('Stendur', '2026-01-05'));
    const e = await publish(tenant, event('Fer', '2026-01-01'));
    failing(site, `/vidburdir/${e.slug}`);
    await unpublish(e, miss);
    const release = await latest(tenant);
    return { tenant, site, siteId, e, release };
  }
  /** The editor's view reads the real clock, so the release is moved instead of the clock. */
  const age = (release: Release, minutes: number) =>
    ownerQuery('update cms.releases set delivered_at = delivered_at - make_interval(mins => $2) where id = $1', [release.id, minutes]);

  it('with housekeeping off: one alert and one mark at the hour, no release, and the editor reads it; a second sweep is silent', async () => {
    const { tenant, siteId, e, release } = await unconfirmed('retention_expiry', 'housekeeping_off');
    await sweep(miss);
    expect(await alerts(tenant, 'delivery.withdrawal_unconfirmed')).toEqual([]);
    expect(await word(e.id)).toBe(t.publish.notConfirmedRetrying);

    await age(release, 61);
    // The word comes from the stored withdrawal and the time alone, before any sweep.
    expect(await word(e.id)).toBe(t.publish.notConfirmed);
    await sweep(miss);
    expect(await alerts(tenant, 'delivery.withdrawal_unconfirmed')).toEqual([[release.id, siteId]]);
    const row = await delivery(release.id, siteId);
    expect(row).toMatchObject({ live_status: 'not_confirmed', last_error: { withdrawal_alerted: expect.any(String) as unknown, withdrawals: [{ entryId: e.id }] } });
    expect((await latest(tenant)).id).toBe(release.id);

    await sweep(miss);
    expect(await alerts(tenant, 'delivery.withdrawal_unconfirmed')).toHaveLength(1);
    expect((await delivery(release.id, siteId))!.last_error!.withdrawal_alerted).toBe(row!.last_error!.withdrawal_alerted);
    expect(await word(e.id)).toBe(t.publish.notConfirmed);

    // Superseded later, the withdrawal's own checks raise no second one.
    await publish(tenant, event('Nýr', '2026-01-03'));
    await sweep(at(10, miss));
    expect(await alerts(tenant, 'delivery.withdrawal_unconfirmed')).toHaveLength(1);
  });

  it('with no switch: the same one alert, and the housekeeping release', async () => {
    const { tenant, siteId, e, release } = await unconfirmed();
    await age(release, 61);
    await sweep(miss);
    await sweep(miss);
    expect(await alerts(tenant, 'delivery.withdrawal_unconfirmed')).toEqual([[release.id, siteId]]);
    expect((await latest(tenant)).number).toBe(release.number + 1);
    expect(await word(e.id)).toBe(t.publish.notConfirmed);
  });

  it('a site no run recorded anything for: one alert, the mark holds, the editor reads it, and the delivery still follows', async () => {
    const { tenant, site, siteId, e, release } = await unconfirmed('retention_expiry', 'housekeeping_off');
    await ownerQuery('delete from cms.site_deliveries where release_id = $1', [release.id]);
    await age(release, 61);
    expect(await word(e.id)).toBe(t.publish.inProgress);
    const db = createAdminClient();
    const { alertUnconfirmedWithdrawals } = await import('../sweep');
    await alertUnconfirmedWithdrawals(db, miss, new Set());
    await alertUnconfirmedWithdrawals(db, miss, new Set());
    expect(await alerts(tenant, 'delivery.withdrawal_unconfirmed')).toEqual([[release.id, siteId]]);
    expect(await word(e.id)).toBe(t.publish.notConfirmed);

    site.override = null;
    await sweep(fast);
    expect((await delivery(release.id, siteId))!.live_status).toBe('ok');
    expect(await word(e.id)).toBe(t.publish.removed);
  });
});
