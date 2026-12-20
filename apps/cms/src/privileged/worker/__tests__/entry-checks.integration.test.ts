// Entries published before a site was connected, against the local stack (entry-checks.ts,
// migration 20261116120000_site_entry_checks; spec §7.4). Each test makes a tenant of its own, with a
// module registered for the run only (generic: three types, one with its own page, one shown on a
// shared page, one with no site integration), publishes through the real path with no site, then
// connects a site that renders whatever the tenant's pointer names (bundle-site.ts) and runs the real
// sweep. The tenants are suspended at the end, so later sweeps leave them alone.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineModule, defineType, text, type ModuleManifest, type SiteEntry } from '@litljomi/cms-schema';
import { editorClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery, pgAs, withTx, closeClient } from '../../../../../../tests/integration/src/sql.ts';
import { modules } from '@/modules/registry';
import { summarizeStatus, waitingIds } from '@/editor/overview';
import { PUBLICATION_STATUS_COLUMNS, displayState, type PublicationStatusRow } from '@/editor/publish/status';
import { t } from '@/i18n/is';
import { processAndDeliver, sweep } from '../pipeline';
import { startBundleSite, type BundleSite } from './bundle-site';

const fast = { pollMs: 50, timeoutMs: 1_500 };
/** For checks meant to miss (the site answers 500): they poll until the window closes, so it is short. */
const miss = { pollMs: 50, timeoutMs: 500 };
const SECRET = 'entry-checks-site-secret';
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
afterAll(async () => {
  for (const s of sites) await s.close();
  for (const id of tenants) await admin('admin_set_tenant_status', { p_tenant_id: id, p_status: 'suspended' }).catch(() => {});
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

/** A module for one tenant: `event` has a page of its own, `person` shows on /folk, `setting` has no site pages. */
function moduleFor(slug: string): ModuleManifest {
  const eventPath = (e: SiteEntry) => `/vidburdir/${e.slug}`;
  return defineModule({
    tenant: slug,
    locale: 'is',
    branding: { name: slug },
    types: [
      defineType({ name: 'event', version: 1, label: 'Viðburður', fields: { title: text({ label: 'Titill', required: true }) }, preview: { title: 'title' }, orderBy: 'title' }),
      defineType({ name: 'person', version: 1, label: 'Starfsmaður', fields: { name: text({ label: 'Nafn', required: true }) }, preview: { title: 'name' }, orderBy: 'name' }),
      defineType({ name: 'setting', version: 1, label: 'Stilling', fields: { value: text({ label: 'Gildi', required: true }) }, preview: { title: 'value' }, orderBy: 'value' }),
    ],
    structure: [{ type: 'event', label: 'Viðburðir' }, { type: 'person', label: 'Starfsfólk' }, { type: 'setting', label: 'Stillingar' }],
    site: {
      event: {
        path: eventPath,
        checks: (e, release) => {
          const expect = release.entries('event').some((x) => x.id === e.id) ? 'present' : 'absent';
          return [
            { path: eventPath(e), expect },
            { path: '/vidburdir', expect },
          ];
        },
      },
      person: { checks: (e, release) => [{ path: '/folk', expect: release.entries('person').some((x) => x.id === e.id) ? 'present' : 'absent' }] },
    },
  });
}

type Tenant = { id: string; slug: string; module: ModuleManifest };

async function newTenant(): Promise<Tenant> {
  const slug = `rc-${randomUUID().slice(0, 8)}`;
  const module = moduleFor(slug);
  modules.push(module);
  registered.push(module);
  const id = await admin<string>('admin_create_tenant', { p_slug: slug, p_name: slug });
  tenants.push(id);
  await admin('admin_add_membership', { p_tenant_id: id, p_user_id: PERSONAS.editor_demo.id });
  return { id, slug, module };
}

const DATA = { event: (n: number) => ({ title: `Viðburður ${n}` }), person: (n: number) => ({ name: `Starfsmaður ${n}` }), setting: (n: number) => ({ value: `Gildi ${n}` }) };

/** Publishes one entry through the real path (request_publish, then the fast path). */
async function publish(tenant: Tenant, type: keyof typeof DATA, n: number): Promise<string> {
  const id = await rpc<string>('create_entry', { p_tenant_id: tenant.id, p_type: type, p_slug: type === 'event' ? `v-${n}` : null });
  const version = await rpc<number>('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: DATA[type](n), p_schema_version: 1, p_title: null, p_sort_at: null });
  await processAndDeliver(await rpc<string>('request_publish', { p_entry_id: id, p_expected_draft_version: version }), fast);
  return id;
}

/**
 * A tenant whose `counts` entries were published with no site, a day ago (the releases are aged: their
 * workers' runs are long over), then a site connected and one more event published to it.
 */
async function connectedLate(counts: Partial<Record<keyof typeof DATA, number>>) {
  const tenant = await newTenant();
  const before: string[] = [];
  for (const [type, n] of Object.entries(counts) as Array<[keyof typeof DATA, number]>) {
    for (let i = 1; i <= n; i++) before.push(await publish(tenant, type, i));
  }
  await ownerQuery(`update cms.releases set created_at = created_at - interval '1 day', delivered_at = delivered_at - interval '1 day' where tenant_id = $1`, [tenant.id]);
  expect(await ownerQuery('select 1 from cms.site_deliveries where tenant_id = $1', [tenant.id])).toEqual([]);
  const site = await startBundleSite(tenant.module, SECRET);
  sites.push(site);
  const siteId = await admin<string>('admin_create_site', {
    p_tenant_id: tenant.id,
    p_base_url: site.origin,
    p_revalidate_url: `${site.origin}/api/cms/revalidate`,
    p_preview_url: null,
    p_webhook_secret: SECRET,
  });
  const after = await publish(tenant, 'event', 999);
  return { tenant, site, siteId, before, after };
}

async function statusRows(tenantId: string): Promise<PublicationStatusRow[]> {
  const { data, error } = await editor.schema('api').from('publication_status').select(PUBLICATION_STATUS_COLUMNS).eq('tenant_id', tenantId);
  if (error) throw new Error(error.message);
  return data as unknown as PublicationStatusRow[];
}
const labelsOf = (rows: PublicationStatusRow[], ids: string[]) => Object.fromEntries(rows.filter((r) => ids.includes(r.entry_id)).map((r) => [r.entry_id, displayState(r).label]));

const checksOf = (siteId: string) =>
  ownerQuery<{ entry_id: string; status: string; attempts: number; next_attempt_at: Date | null; content_hash: string | null }>(
    'select entry_id, status, attempts, next_attempt_at, content_hash from cms.site_entry_checks where site_id = $1 order by entry_id',
    [siteId],
  );
const statusCounts = async (siteId: string) => Object.fromEntries((await ownerQuery<{ status: string; n: number }>('select status, count(*)::int as n from cms.site_entry_checks where site_id = $1 group by 1', [siteId])).map((r) => [r.status, r.n]));

/** What the reconciliation must never change. */
const invariants = async (tenantId: string) =>
  (await ownerQuery(
    `select (select count(*)::int from cms.publish_requests where tenant_id = $1) as requests,
            (select count(*)::int from cms.revisions where tenant_id = $1) as revisions,
            (select count(*)::int from cms.releases where tenant_id = $1) as releases,
            (select max(number) from cms.releases where tenant_id = $1) as max_release,
            (select md5(string_agg(id::text || coalesce(last_published_at::text, '') || coalesce(first_published_at::text, ''), ',' order by id))
               from cms.entries where tenant_id = $1) as published_at`,
    [tenantId],
  ))[0];
const versions = async (siteId: string) =>
  (await ownerQuery("select string_agg(ctid::text, ',' order by entry_id) as v, max(updated_at)::text as u from cms.site_entry_checks where site_id = $1", [siteId]))[0];

describe('entries published before the site was connected', () => {
  it('are checked on the site by the sweep, ten at a time, and confirmed; nothing is published again', async () => {
    const { tenant, site, siteId, before, after } = await connectedLate({ event: 7, person: 4, setting: 1 });
    const setting = before[before.length - 1]!;

    // Before any sweep: pending checks, never "Ekki staðfest á vef", and nothing waits.
    let rows = await statusRows(tenant.id);
    expect(Object.values(labelsOf(rows, before))).toEqual(before.map(() => t.publish.checkPending));
    expect(labelsOf(rows, [after])).toEqual({ [after]: t.publish.live });
    expect(waitingIds([], summarizeStatus(rows))).toEqual([]);
    expect(summarizeStatus(rows).failed).toBe(false);
    const unchanged = await invariants(tenant.id);

    await sweep(fast);
    const first = await checksOf(siteId);
    expect(first.filter((c) => c.status !== 'pending').length).toBeLessThanOrEqual(10);
    expect(first.filter((c) => c.status !== 'pending').length).toBeGreaterThan(0);
    for (let i = 0; i < 5 && (await statusCounts(siteId)).pending; i++) await sweep(fast);

    expect(await statusCounts(siteId)).toEqual({ confirmed: 11, nothing_checked: 1 });
    rows = await statusRows(tenant.id);
    expect(labelsOf(rows, before)).toEqual(Object.fromEntries(before.map((id) => [id, id === setting ? t.publish.liveNothingChecked : t.publish.live])));
    expect(waitingIds([], summarizeStatus(rows))).toEqual([]);
    // Proven by the entry's own marker and hash: the hash it was proven by is the one the site renders.
    const served = new Map(Object.values(site.rendered()!.entries).flat().map((e) => [e.id, e.contentHash]));
    for (const c of await checksOf(siteId)) expect(c.content_hash).toBe(served.get(c.entry_id));
    expect(await invariants(tenant.id)).toEqual(unchanged);

    // Idempotent: more sweeps, even days later, write nothing and fetch nothing.
    // (The entry published to the site gets its proof's second look first: proof-checks.ts.)
    await sweep({ ...fast, now: () => Date.now() + 6 * MINUTE });
    const written = await versions(siteId);
    const fetched = site.requests.length;
    await sweep(fast);
    await sweep({ ...fast, now: () => Date.now() + 3 * 24 * 60 * MINUTE });
    expect(await versions(siteId)).toEqual(written);
    expect(site.requests.length).toBe(fetched);
  });

  it('a site answering 500 is checked again on the schedule, and confirmed once it answers', async () => {
    const { tenant, site, siteId, before } = await connectedLate({ event: 1 });
    const [entry] = before;
    const page = '/vidburdir/v-1';
    site.override = (path) => (path === page ? { status: 500, html: '' } : undefined);
    const t0 = Date.now();
    await sweep({ ...miss, now: () => t0 });
    const [missed] = await checksOf(siteId);
    expect(missed).toMatchObject({ entry_id: entry, status: 'pending', attempts: 1 });
    expect(missed!.next_attempt_at!.getTime()).toBe(t0 + MINUTE);
    expect(labelsOf(await statusRows(tenant.id), [entry!])).toEqual({ [entry!]: t.publish.checkPending });

    const hits = site.hits(page);
    await sweep({ ...fast, now: () => t0 + 30_000 });
    expect(site.hits(page)).toBe(hits);

    site.override = null;
    await sweep({ ...fast, now: () => t0 + MINUTE });
    expect(await checksOf(siteId)).toEqual([expect.objectContaining({ entry_id: entry, status: 'confirmed', attempts: 2 })]);
    expect(labelsOf(await statusRows(tenant.id), [entry!])).toEqual({ [entry!]: t.publish.live });
  });

  it('checks that keep missing end unconfirmed after ten attempts, with one alert for the site, and wait for nothing', { timeout: 300_000 }, async () => {
    const { tenant, site, siteId, before } = await connectedLate({ event: 2 });
    site.override = (path) => (path.startsWith('/vidburdir/v-') && path !== '/vidburdir/v-999' ? { status: 500, html: '' } : undefined);
    let now = Date.now();
    for (let i = 0; i < 12; i++) {
      await sweep({ ...miss, now: () => now });
      const rows = await checksOf(siteId);
      if (rows.every((r) => r.status === 'unconfirmed')) break;
      now = Math.max(...rows.map((r) => r.next_attempt_at?.getTime() ?? now));
    }
    expect((await checksOf(siteId)).map((r) => [r.status, r.attempts])).toEqual([
      ['unconfirmed', 10],
      ['unconfirmed', 10],
    ]);
    const alerts = await ownerQuery<{ details: Record<string, unknown> }>('select details from cms.audit_log where action = $1 and details ->> $2 = $3', [
      'system.alert.delivery.entry_checks_unconfirmed',
      'siteId',
      siteId,
    ]);
    expect(alerts.map((a) => a.details)).toEqual([expect.objectContaining({ tenantId: tenant.id, siteId, attempts: 10 })]);
    const rows = await statusRows(tenant.id);
    expect(labelsOf(rows, before)).toEqual(Object.fromEntries(before.map((id) => [id, t.publish.checkFinal])));
    expect(rows.filter((r) => before.includes(r.entry_id)).map((r) => displayState(r).tone)).toEqual(['warning', 'warning']);
    expect(waitingIds([], summarizeStatus(rows))).toEqual([]);

    // Final: never claimed again.
    const fetched = site.requests.length;
    await sweep({ ...fast, now: () => now + 2 * 24 * 60 * MINUTE });
    expect(site.requests.length).toBe(fetched);
  });

  it('two sweeps at once check each entry once', async () => {
    const { siteId } = await connectedLate({ event: 3, person: 2 });
    await Promise.all([sweep(fast), sweep(fast)]);
    expect((await checksOf(siteId)).map((r) => [r.status, r.attempts])).toEqual(Array.from({ length: 5 }, () => ['confirmed', 1]));
  });

  it('a claim held by one transaction is skipped by another, not waited for', async () => {
    const { tenant, siteId } = await connectedLate({ event: 2 });
    // The rows exist (a first claim), and are free again.
    await withTx('service', (w) => w.query('select * from api.worker_claim_entry_checks(now(), 10)'));
    await ownerQuery('update cms.site_entry_checks set claimed_at = null where site_id = $1', [siteId]);
    const one = await pgAs('service');
    const two = await pgAs('service');
    try {
      const held = (await one.query('select entry_id from api.worker_claim_entry_checks(now(), 10) where tenant_id = $1', [tenant.id])).rows;
      expect(held).toHaveLength(2);
      const started = Date.now();
      const other = (await two.query('select entry_id from api.worker_claim_entry_checks(now(), 10) where tenant_id = $1', [tenant.id])).rows;
      expect(other).toEqual([]);
      expect(Date.now() - started).toBeLessThan(2_000);
    } finally {
      await closeClient(one);
      await closeClient(two);
    }
  });
});
