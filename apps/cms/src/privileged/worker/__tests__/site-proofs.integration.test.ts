// What each site was shown to hold, against the local stack (decision 107; migration
// 20261220110000_site_proofs; proofs.ts, proof-checks.ts; spec §7.4;
// docs/plans/publishing-architecture.md, stage 2a). As entry-checks.integration.test.ts: a tenant of
// its own per test, with a module registered for the run only, published through the real path to a
// site that renders whatever the tenant's pointer names.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineModule, defineType, image, reference, text, type ModuleManifest, type SiteEntry } from '@litljomi/cms-schema';
import type { Bundle } from '@litljomi/cms-sdk';
import { editorClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, closeClient, expectBlocked, ownerQuery, pgAs, withTx } from '../../../../../../tests/integration/src/sql.ts';
import { displayState, PUBLICATION_STATUS_COLUMNS, type PublicationStatusRow } from '@/editor/publish/status';
import { t } from '@/i18n/is';
import { modules } from '@/modules/registry';
import { createAdminClient } from '../../admin-client';
import { deliverTenant } from '../deliver';
import { processAndDeliver, sweep } from '../pipeline';
import { processRequestById } from '../process-request';
import { checkProofs, openLostProofs } from '../proof-checks';
import { startBundleSite, type BundleSite } from './bundle-site';
import { entryMarker, html } from './fake-site';
import { TEST_JPEG, TEST_JPEG_METADATA } from './test-image';

const fast = { pollMs: 50, timeoutMs: 1_500 };
/** For checks meant to miss: they poll until the window closes, so it is short. */
const miss = { pollMs: 50, timeoutMs: 300 };
/**
 * For a miss whose reason is asserted: one look and its early rechecks (live-check.ts), the last of them
 * two seconds into a four-second window, so that a busy machine has time to make one: a fetch still
 * waiting for its turn when the window closes is not made (`timeout`), as can happen with `miss`.
 */
const missWithReason = { pollMs: 60_000, timeoutMs: 4_000 };
const SECRET = 'site-proofs-secret';
const MINUTE = 60_000;

let editor: SupabaseClient;
const registered: ModuleManifest[] = [];
const tenants: string[] = [];
const sites: BundleSite[] = [];

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  editor = await editorClient('editor_demo');
  // What other suites left to look at on this stack would be claimed first, ten a sweep, and these tests' own
  // left waiting: no second look of theirs is due any more, and their pending proofs wait a week.
  await ownerQuery('update cms.site_entry_proofs set second_due_at = null where second_due_at is not null');
  await ownerQuery(`update cms.site_entry_proofs set next_attempt_at = now() + interval '7 days' where status = 'pending'`);
  await ownerQuery(`update cms.site_order_proofs set next_attempt_at = now() + interval '7 days' where status = 'pending'`);
});
// A claim takes what is due of every active tenant, so each test leaves none of its own behind.
afterEach(async () => {
  vi.restoreAllMocks();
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

/** `event` has a page of its own and a list, `card` is ordered by hand on /spjold, `setting` has no site pages. */
function moduleFor(slug: string): ModuleManifest {
  const title = text({ label: 'Titill', required: true });
  const path = (e: SiteEntry) => `/vidburdir/${e.slug}`;
  const present = (e: SiteEntry, release: { entries(t: string): SiteEntry[] }) => (release.entries(e.type).some((x) => x.id === e.id) ? ('present' as const) : ('absent' as const));
  return defineModule({
    tenant: slug,
    locale: 'is',
    branding: { name: slug },
    types: [
      defineType({
        name: 'event',
        version: 1,
        label: 'Viðburður',
        fields: { title, photo: image({ label: 'Mynd' }), related: reference({ label: 'Tengt', to: ['event'] }) },
        preview: { title: 'title' },
        orderBy: 'title',
      }),
      defineType({ name: 'card', version: 1, label: 'Spjald', fields: { title }, preview: { title: 'title' }, orderBy: 'manual' }),
      defineType({ name: 'setting', version: 1, label: 'Stilling', fields: { title }, preview: { title: 'title' }, orderBy: 'title' }),
    ],
    structure: [{ type: 'event', label: 'Viðburðir' }, { type: 'card', label: 'Spjöld' }, { type: 'setting', label: 'Stillingar' }],
    site: {
      event: { path, checks: (e, release) => [{ path: path(e), expect: present(e, release) }, { path: '/vidburdir', expect: present(e, release) }] },
      card: {
        checks: (e, release) => [{ path: '/spjold', expect: present(e, release) }],
        ordered: (release) => [{ path: '/spjold', ids: release.entries('card').map((e) => e.id) }],
      },
    },
  });
}

type Tenant = { id: string; slug: string; module: ModuleManifest };
async function newTenant(): Promise<Tenant> {
  const slug = `sp-${randomUUID().slice(0, 8)}`;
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
    p_tenant_id: tenant.id,
    p_base_url: site.origin,
    p_revalidate_url: `${site.origin}/api/cms/revalidate`,
    p_preview_url: null,
    p_webhook_secret: SECRET,
  });
  return { site, siteId };
}
async function withSite() {
  const tenant = await newTenant();
  return { tenant, ...(await connect(tenant)) };
}

type Entry = { id: string; slug: string | null; version: number };
type Options = Parameters<typeof processAndDeliver>[1];
const save = (id: string, version: number, data: Record<string, unknown>) =>
  rpc<number>('save_draft', { p_entry_id: id, p_expected_version: version, p_data: data, p_schema_version: 1, p_title: null, p_sort_at: null });
async function draft(tenant: Tenant, type: string, data: Record<string, unknown>): Promise<Entry> {
  const slug = type === 'event' ? `v-${randomUUID().slice(0, 8)}` : null;
  const id = await rpc<string>('create_entry', { p_tenant_id: tenant.id, p_type: type, p_slug: slug });
  return { id, slug, version: await save(id, 1, data) };
}
const request = (e: Entry) => rpc<string>('request_publish', { p_entry_id: e.id, p_expected_draft_version: e.version });
/** Commits a publish without building: it waits for the next release. */
async function commit(e: Entry) {
  expect((await processRequestById(await request(e))).status).toBe('committed');
}
async function publish(tenant: Tenant, type: string, data: Record<string, unknown>, options: Options = fast): Promise<Entry> {
  const e = await draft(tenant, type, data);
  await processAndDeliver(await request(e), options);
  return e;
}
async function republish(e: Entry, data: Record<string, unknown>, options: Options = fast) {
  e.version = await save(e.id, e.version, data);
  await processAndDeliver(await request(e), options);
}
const unpublish = async (e: Entry, options: Options = fast) => processAndDeliver(await rpc<string>('request_unpublish', { p_entry_id: e.id }), options);
/** A release with whatever waits, or with nothing new. */
async function build(tenant: Tenant, options: Parameters<typeof deliverTenant>[1] = fast) {
  const result = await deliverTenant(tenant.id, options);
  expect(result.status, JSON.stringify(result)).toBe('delivered');
  return result.number!;
}

async function photo(tenant: Tenant): Promise<string> {
  const id = randomUUID();
  const path = `${tenant.id}/${id}/mynd.jpg`;
  const { error } = await editor.storage.from('media-private').upload(path, TEST_JPEG, { contentType: 'image/jpeg' });
  if (error) throw error;
  await rpc('register_asset', { p_asset_id: id, p_tenant_id: tenant.id, p_original_path: path, p_filename: 'mynd.jpg', ...TEST_JPEG_METADATA });
  return id;
}
const caption = (assetId: string, value: string) => rpc('update_asset_text', { p_asset_id: assetId, p_default_alt: null, p_caption: value, p_credit: null });
const withPhoto = (title: string, assetId: string) => ({ title, photo: { _ref: assetId, _kind: 'asset', alt: 'Mynd' } });
const referring = (title: string, to: Entry) => ({ title, related: { _ref: to.id, _kind: 'entry' } });

type Proof = { entry_id: string; release_number: number; expect: string; content_hash: string | null; status: string; attempts: number; next_attempt_at: Date | null; updated_at: Date; last_error: unknown; proven_by: string | null; second_due_at: Date | null; second_status: string | null; second_error: unknown };
const proofs = async (siteId: string) =>
  new Map((await ownerQuery<Proof>('select * from cms.site_entry_proofs where site_id = $1 order by entry_id', [siteId])).map((r) => [r.entry_id, r]));
const orderProof = async (siteId: string) =>
  (await ownerQuery<{ release_number: number; order_version: number | null; pages: unknown; status: string; attempts: number; last_error: unknown }>(
    'select * from cms.site_order_proofs where site_id = $1',
    [siteId],
  ))[0];
const latest = async (tenantId: string) =>
  (await ownerQuery<{ number: number }>(`select max(number) as number from cms.releases where tenant_id = $1 and status = 'delivered'`, [tenantId]))[0]!.number;
const hashIn = (b: Bundle | null, id: string) => Object.values(b?.entries ?? {}).flat().find((e) => e.id === id)?.contentHash;
/** The entries whose proof names the release `number`. */
const about = async (siteId: string, number: number) => [...(await proofs(siteId)).values()].filter((p) => p.release_number === number).map((p) => p.entry_id).sort();

/**
 * Every request whose delivery to a site and whose entry's proof there are about the same release. The
 * proof is written from the delivery's own look, so that the two agree shows that it was recorded
 * right, and nothing about the check: that is what the second look is for (below).
 */
const EVIDENCE = `
  select q.entry_id, r.number, d.live_status as live, x.status as proof,
         (d.live_status = 'ok') = (x.status in ('confirmed', 'nothing_checked')) as agrees,
         exists (select 1 from pg_catalog.jsonb_array_elements(d.last_error -> 'failures') f
                 where f ->> 'entryId' = q.entry_id::text) as missed
  from cms.publish_requests q
  join cms.releases r on r.id = q.release_id and r.status = 'delivered'
  join cms.site_deliveries d on d.release_id = r.id
  join cms.site_entry_proofs x on x.site_id = d.site_id and x.entry_id = q.entry_id and x.release_id = r.id`;
const evidence = (tenantId: string) =>
  ownerQuery<{ entry_id: string; number: number; live: string; proof: string; agrees: boolean; missed: boolean }>(`${EVIDENCE} where q.tenant_id = $1 order by r.number, q.entry_id`, [tenantId]);
async function expectAgreement(tenantId: string, live: string, proof: string, e: Entry) {
  const rows = await evidence(tenantId);
  expect(rows.filter((r) => !r.agrees)).toEqual([]);
  expect(rows.filter((r) => r.entry_id === e.id).at(-1)).toMatchObject({ live, proof });
}

describe('a requested entry: its proof records what its delivery found', () => {
  it('published, published again and withdrawn, each proven by the delivery itself', async () => {
    const { tenant, site, siteId } = await withSite();
    await publish(tenant, 'event', { title: 'Stendur' }); // the list keeps a page when the other goes
    await sweep(fast);
    const e = await publish(tenant, 'event', { title: 'Einn' });
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ expect: 'present', content_hash: hashIn(site.rendered(), e.id), status: 'confirmed', attempts: 1, release_number: await latest(tenant.id) });
    await expectAgreement(tenant.id, 'ok', 'confirmed', e);

    await republish(e, { title: 'Tveir' });
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ content_hash: hashIn(site.rendered(), e.id), status: 'confirmed', release_number: await latest(tenant.id) });
    await expectAgreement(tenant.id, 'ok', 'confirmed', e);

    await unpublish(e);
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ expect: 'absent', content_hash: null, status: 'confirmed', release_number: await latest(tenant.id) });
    await expectAgreement(tenant.id, 'ok', 'confirmed', e);

    // A later sweep has nothing to check on the entry's page.
    const fetched = site.hits(`/vidburdir/${e.slug}`);
    await sweep(fast);
    expect(site.hits(`/vidburdir/${e.slug}`)).toBe(fetched);
  });

  it('an entry no page is checked for: live, and nothing_checked', async () => {
    const { tenant } = await withSite();
    const e = await publish(tenant, 'setting', { title: 'Stilling' });
    await expectAgreement(tenant.id, 'ok', 'nothing_checked', e);
  });

  // The retries here are the sweep's: each runs the delivery again and records its outcome on the proof.
  it.each(['publish', 'unpublish'] as const)('a missed %s is missed on both, retried on one schedule without fetching twice, and confirmed on both', async (kind) => {
    const { tenant, site, siteId } = await withSite();
    await publish(tenant, 'event', { title: 'Stendur' });
    const t0 = Date.now();
    const e = await draft(tenant, 'event', { title: 'Seinkar' });
    if (kind === 'unpublish') await processAndDeliver(await request(e), fast);
    const page = `/vidburdir/${e.slug}`;
    site.override = (path) => (path === page ? { status: 500, html: '' } : undefined);
    await processAndDeliver(await (kind === 'publish' ? request(e) : rpc<string>('request_unpublish', { p_entry_id: e.id })), { ...miss, now: () => t0 });
    await expectAgreement(tenant.id, 'not_confirmed', 'pending', e);
    const schedule = async () =>
      (await ownerQuery<{ live: Date; proof: Date; attempts: number }>(
        `select d.next_attempt_at as live, x.next_attempt_at as proof, x.attempts from cms.site_entry_proofs x
         join cms.site_deliveries d on d.release_id = x.release_id and d.site_id = x.site_id where x.site_id = $1 and x.entry_id = $2`,
        [siteId, e.id],
      ))[0]!;
    expect(await schedule()).toEqual({ live: new Date(t0 + MINUTE), proof: new Date(t0 + MINUTE), attempts: 1 });

    // Due, and still failing: the delivery's retry is the check, and the proof's step leaves it alone.
    await sweep({ ...miss, now: () => t0 + MINUTE });
    await expectAgreement(tenant.id, 'not_confirmed', 'pending', e);
    expect(await schedule()).toMatchObject({ attempts: 2 });

    site.override = null;
    await sweep({ ...fast, now: () => t0 + 10 * MINUTE });
    await expectAgreement(tenant.id, 'ok', 'confirmed', e);
    // Three attempts, the last two by the sweep's retries of the delivery, and the proof is the delivery's.
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ attempts: 3, proven_by: 'delivery' });
  });

  it('one of two entries missing: the delivery is unconfirmed for both, the proof only for the one', async () => {
    const { tenant, site } = await withSite();
    const good = await draft(tenant, 'event', { title: 'Í lagi' });
    const bad = await draft(tenant, 'event', { title: 'Bregst' });
    await commit(good);
    site.override = (path) => (path === `/vidburdir/${bad.slug}` ? { status: 500, html: '' } : undefined);
    await processAndDeliver(await request(bad), miss);
    const rows = new Map((await evidence(tenant.id)).map((r) => [r.entry_id, r]));
    expect(rows.get(bad.id)).toMatchObject({ live: 'not_confirmed', proof: 'pending', agrees: true, missed: true });
    expect(rows.get(good.id)).toMatchObject({ live: 'not_confirmed', proof: 'confirmed', agrees: false, missed: false });
  });

  it('a delivery superseded before it was confirmed: the sweep proves the entry, which the new release left as it was', async () => {
    const { tenant, site, siteId } = await withSite();
    const e = await draft(tenant, 'event', { title: 'Fyrri' });
    site.override = (path) => (path === `/vidburdir/${e.slug}` ? { status: 500, html: '' } : undefined);
    await processAndDeliver(await request(e), miss);
    const number = await latest(tenant.id);
    site.override = null;
    await publish(tenant, 'event', { title: 'Seinni' });
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ status: 'pending', release_number: number });
    await sweep({ ...fast, now: () => Date.now() + 2 * MINUTE });
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ status: 'confirmed', release_number: number, proven_by: 'sweep' });
  });
});

describe('a second, independent look at what a delivery proved', () => {
  const second = async (siteId: string, e: Entry) => {
    const { status, proven_by, second_status, second_due_at } = (await proofs(siteId)).get(e.id)!;
    return { status, proven_by, second_status, due: second_due_at !== null };
  };
  const at = (minutes: number) => ({ ...fast, now: () => Date.now() + minutes * MINUTE });

  it('is made by the sweep, once, five minutes later, with one fetch of its own', async () => {
    const { tenant, site, siteId } = await withSite();
    const e = await publish(tenant, 'event', { title: 'Einu sinni enn' });
    const page = `/vidburdir/${e.slug}`;
    const hits = site.hits(page);
    expect(await second(siteId, e)).toEqual({ status: 'confirmed', proven_by: 'delivery', second_status: null, due: true });
    await sweep(at(4));
    expect(site.hits(page)).toBe(hits);
    await sweep(at(6));
    expect(site.hits(page)).toBe(hits + 1);
    expect(await second(siteId, e)).toEqual({ status: 'confirmed', proven_by: 'delivery', second_status: 'confirmed', due: false });
    await sweep(at(30));
    expect(site.hits(page)).toBe(hits + 1);
  });

  it('disagrees when the page no longer shows the content, beside the proof and after one retry; a new release starts over', async () => {
    const { tenant, site, siteId } = await withSite();
    const e = await publish(tenant, 'event', { title: 'Hverfur' });
    const page = `/vidburdir/${e.slug}`;
    site.override = (path) => (path === page ? { status: 200, html: html('', entryMarker(e.id, 'annað')) } : undefined);
    await checkProofs(createAdminClient(), at(6));
    expect(await second(siteId, e)).toEqual({ status: 'confirmed', proven_by: 'delivery', second_status: 'missed', due: true });
    await checkProofs(createAdminClient(), at(12));
    expect(await second(siteId, e)).toEqual({ status: 'confirmed', proven_by: 'delivery', second_status: 'missed', due: false });
    expect((await proofs(siteId)).get(e.id)!.second_error).toEqual({ code: 'live_not_confirmed', failures: [{ path: page, reason: 'stale_hash' }] });
    site.override = null;
    await republish(e, { title: 'Aftur' });
    expect(await second(siteId, e)).toEqual({ status: 'confirmed', proven_by: 'delivery', second_status: null, due: true });
  });
});

describe('an opening that was lost', () => {
  /** The admin client whose openings are lost, as when the worker is killed before they are made. */
  const losingOpenings = () =>
    new Proxy(createAdminClient(), {
      get(target, property, receiver) {
        if (property !== 'rpc') return Reflect.get(target, property, receiver) as unknown;
        return (fn: string, args: Record<string, unknown>) =>
          fn === 'worker_open_proofs' ? Promise.resolve({ data: null, error: { code: '57014', message: 'canceled' }, status: 500 }) : target.rpc(fn, args);
      },
    }) as never;
  const opened = async (tenantId: string, number: number) =>
    (await ownerQuery<{ opened: boolean }>('select proofs_opened_at is not null as opened from cms.releases where tenant_id = $1 and number = $2', [tenantId, number]))[0]!.opened;

  it('is made by a sweep once the worker can no longer be running: the proof of the old content does not stand', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { tenant, siteId } = await withSite();
    const picture = await photo(tenant);
    const e = await publish(tenant, 'event', withPhoto('Mynd', picture));
    const before = (await proofs(siteId)).get(e.id)!;
    await caption(picture, 'Nýr texti');
    const number = await build(tenant, { ...fast, db: losingOpenings() });
    expect(await opened(tenant.id, number)).toBe(false);
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ status: 'confirmed', release_number: before.release_number });

    await sweep({ ...fast, now: () => Date.now() + 6 * MINUTE });
    expect(await opened(tenant.id, number)).toBe(false); // its worker could still be running
    await sweep({ ...fast, now: () => Date.now() + 8 * MINUTE });
    expect(await opened(tenant.id, number)).toBe(true);
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ status: 'confirmed', proven_by: 'sweep', release_number: number });
  });

  it('or by the next release’s, which covers it, an order included', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { tenant, siteId } = await withSite();
    const picture = await photo(tenant);
    const e = await publish(tenant, 'event', withPhoto('Mynd', picture));
    const cards = [await publish(tenant, 'card', { title: 'Eitt' }), await publish(tenant, 'card', { title: 'Tvö' })] as const;
    await caption(picture, 'Nýr texti');
    await rpc('move_entry', { p_entry_id: cards[0].id, p_target_id: cards[1].id, p_place: 'before' });
    const lost = await build(tenant, { ...fast, db: losingOpenings() });
    await publish(tenant, 'setting', { title: 'Óskylt' });
    const number = await latest(tenant.id);
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ status: 'pending', release_number: lost });
    expect(await orderProof(siteId)).toMatchObject({ status: 'pending', release_number: number, pages: [{ path: '/spjold', ids: [cards[0].id, cards[1].id] }] });
  });
});

// The proofs' negative cases, each on a page a site would really serve: it is not confirmed while the
// page is wrong, with the reason; it is once the page is right; and left wrong, it ends unconfirmed.
describe('a page that is wrong', () => {
  type Row = { status: string; attempts: number; last_error: unknown; next_attempt_at: Date | null };
  type Case = {
    site: BundleSite;
    /** Puts something new to prove on the site, while the page is wrong. */
    change: () => Promise<unknown>;
    wrong: NonNullable<BundleSite['override']>;
    row: () => Promise<Row>;
    look: (options: { pollMs: number; timeoutMs: number; now: () => number }) => Promise<void>;
    failure: { path: string; reason: string };
  };
  const bySweepStep: Case['look'] = (options) => checkProofs(createAdminClient(), options);

  async function caseOf(kind: string): Promise<Case> {
    const { tenant, site, siteId } = await withSite();
    const other = await publish(tenant, 'event', { title: 'Stendur' });
    const cards: Entry[] = [];
    if (kind.startsWith('list')) for (const title of ['Eitt', 'Tvö', 'Þrjú']) cards.push(await publish(tenant, 'card', { title }));
    const picture = await photo(tenant);
    const e = await publish(tenant, 'event', withPhoto('Mynd', picture));
    await sweep(fast);
    const page = (path: string, ...ids: string[]) => (asked: string) =>
      asked === path ? { status: 200, html: html('', ids.map((id) => entryMarker(id, hashIn(site.rendered(), id) ?? 'x')).join('')) } : undefined;
    const entryRow = async () => (await proofs(siteId)).get(e.id)!;
    let n = 0;
    const shared = async () => {
      await caption(picture, `Texti ${++n}`);
      await build(tenant, miss);
    };
    const order = () => cards.map((c) => c.id);
    const moved = async () => {
      await rpc('move_entry', { p_entry_id: cards[2]!.id, p_target_id: cards[0]!.id, p_place: 'after' });
      cards.splice(0, 3, cards[0]!, cards[2]!, cards[1]!);
      await build(tenant, miss);
    };
    switch (kind) {
      case 'the old content': {
        const old = entryMarker(e.id, hashIn(site.rendered(), e.id)!);
        return { site, change: shared, wrong: (asked) => (asked === `/vidburdir/${e.slug}` ? { status: 200, html: html('', old) } : undefined), row: entryRow, look: bySweepStep, failure: { path: `/vidburdir/${e.slug}`, reason: 'stale_hash' } };
      }
      case 'a list without the entry':
        return { site, change: shared, wrong: page('/vidburdir', other.id), row: entryRow, look: bySweepStep, failure: { path: '/vidburdir', reason: 'marker_missing' } };
      case 'list in another order':
      case 'list with one missing': {
        const reordered = kind === 'list in another order';
        const wrong: Case['wrong'] = (asked) => page('/spjold', ...(reordered ? order().reverse() : order().slice(1)))(asked);
        return { site, change: moved, wrong, row: async () => (await orderProof(siteId)) as unknown as Row, look: bySweepStep, failure: { path: '/spjold', reason: reordered ? 'order_differs' : 'entry_missing' } };
      }
      default: {
        // Withdrawn by request, so its delivery and then the sweep check it.
        const change = async () => {
          if (n++ > 0) {
            site.override = null;
            await republish(e, { title: 'Aftur' });
            site.override = wrong;
          }
          await unpublish(e, miss);
        };
        const wrong = page('/vidburdir', other.id, e.id);
        return { site, change, wrong, row: entryRow, look: (options) => sweep(options), failure: { path: '/vidburdir', reason: 'marker_present' } };
      }
    }
  }

  it.each(['the old content', 'a list without the entry', 'list in another order', 'list with one missing', 'a list with a removed entry still on it'])('%s', { timeout: 300_000 }, async (kind) => {
    const c = await caseOf(kind);
    c.site.override = c.wrong;
    await c.change();
    if ((await c.row()).attempts === 0) await c.look({ ...missWithReason, now: Date.now });
    const missed = await c.row();
    expect(missed).toMatchObject({ status: 'pending', attempts: 1, last_error: { code: 'live_not_confirmed', failures: [c.failure] } });

    c.site.override = null;
    await c.look({ ...fast, now: () => missed.next_attempt_at!.getTime() });
    expect(await c.row()).toMatchObject({ status: 'confirmed', attempts: 2 });

    // Wrong again after the next change, and left so.
    c.site.override = c.wrong;
    await c.change();
    let now = Date.now();
    for (let i = 0; i < 25 && (await c.row()).status === 'pending'; i++) {
      // The tenth miss ends it (the 24 hours never come first on this schedule), so its reason is the
      // last one's: the looks from the eighth on get the window load can't use up.
      const window = (await c.row()).attempts >= 7 ? missWithReason : miss;
      await c.look({ ...window, now: () => now });
      now = Math.max(now, (await c.row()).next_attempt_at?.getTime() ?? now);
    }
    expect(await c.row()).toMatchObject({ status: 'unconfirmed', last_error: { failures: [c.failure] } });
  });
});

describe('a change from outside an entry', () => {
  it('a caption change is proven for exactly the entries that use the file', async () => {
    const { tenant, site, siteId } = await withSite();
    const picture = await photo(tenant);
    await caption(picture, 'Fyrri texti');
    const users = [await publish(tenant, 'event', withPhoto('A', picture)), await publish(tenant, 'event', withPhoto('B', picture))];
    const other = await publish(tenant, 'event', { title: 'Án myndar' });
    const before = await proofs(siteId);

    await caption(picture, 'Nýr texti');
    const number = await build(tenant);
    const ids = users.map((u) => u.id).sort();
    expect(await about(siteId, number)).toEqual(ids);
    let now = await proofs(siteId);
    for (const id of ids) expect(now.get(id)).toMatchObject({ status: 'pending', attempts: 0, content_hash: hashIn(site.rendered(), id) });
    for (const id of ids) expect(now.get(id)!.content_hash).not.toBe(before.get(id)!.content_hash);
    expect(now.get(other.id)).toEqual(before.get(other.id));

    await sweep(fast);
    now = await proofs(siteId);
    for (const id of ids) expect(now.get(id)).toMatchObject({ status: 'confirmed', release_number: number });
    expect(now.get(other.id)).toEqual(before.get(other.id));
  });

  // Stage 2b (20261227100000_status_by_content_proofs): what the editor sees reads the proof only with
  // the switch on for the tenant. The switch is one owner's statement, as on production.
  it('with status_by_content on, an entry whose file a later release changed waits for its proof; off, it is as today', async () => {
    const { tenant } = await withSite();
    const picture = await photo(tenant);
    await caption(picture, 'Fyrri texti');
    const user = await publish(tenant, 'event', withPhoto('A', picture));
    const other = await publish(tenant, 'event', { title: 'Án myndar' });
    const shown = async (e: Entry) => {
      const { data, error } = await editor.schema('api').from('publication_status').select(PUBLICATION_STATUS_COLUMNS).eq('entry_id', e.id).single();
      if (error) throw new Error(`publication_status: ${error.code}`);
      const row = data as unknown as PublicationStatusRow;
      return { proof: row.content_proof, label: displayState(row).label };
    };
    expect(await shown(user)).toEqual({ proof: null, label: t.publish.live });

    await caption(picture, 'Nýr texti');
    await build(tenant);
    expect(await shown(user), 'off').toEqual({ proof: null, label: t.publish.live });
    await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('status_by_content', $1)`, [tenant.id]);
    try {
      expect(await shown(user)).toEqual({ proof: 'pending', label: t.publish.revalidated });
      expect(await shown(other), 'an entry the release did not change').toEqual({ proof: null, label: t.publish.live });
      await sweep(fast);
      expect(await shown(user), 'proven by the sweep').toEqual({ proof: null, label: t.publish.live });
    } finally {
      await ownerQuery(`delete from cms.feature_switches where feature = 'status_by_content' and tenant_id = $1`, [tenant.id]);
    }
  });

  it('a title change is proven for the entry, by its delivery, and for those that refer to it, by the sweep', async () => {
    const { tenant, siteId } = await withSite();
    const target = await publish(tenant, 'event', { title: 'Heiti' });
    const referrer = await publish(tenant, 'event', referring('Vísar', target));
    const other = await publish(tenant, 'event', { title: 'Ótengd' });
    await republish(target, { title: 'Nýtt heiti' });
    const number = await latest(tenant.id);
    expect(await about(siteId, number)).toEqual([target.id, referrer.id].sort());
    let now = await proofs(siteId);
    expect([now.get(target.id)!.status, now.get(referrer.id)!.status, now.get(other.id)!.release_number]).toEqual(['confirmed', 'pending', number - 1]);
    await sweep(fast);
    now = await proofs(siteId);
    expect(now.get(referrer.id)).toMatchObject({ status: 'confirmed', release_number: number });
  });

  it('a page still showing the old hash is not a proof; a change made meanwhile starts the proof over at its own hash', async () => {
    const { tenant, site, siteId } = await withSite();
    const picture = await photo(tenant);
    const e = await publish(tenant, 'event', withPhoto('Mynd', picture));
    const old = hashIn(site.rendered(), e.id)!;
    await caption(picture, 'Annar texti');
    const first = await build(tenant);
    site.override = (path) => (path.startsWith('/vidburdir') ? { status: 200, html: html('', entryMarker(e.id, old)) } : undefined);
    await checkProofs(createAdminClient(), miss);
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ status: 'pending', attempts: 1, release_number: first });

    // Claimed for the first change; then a second one is released before the result is in.
    await ownerQuery('update cms.site_entry_proofs set next_attempt_at = null where site_id = $1', [siteId]);
    const [claim] = await admin<Array<{ entry_id: string; claimed_at: string; release_id: string; content_hash: string }>>('worker_claim_proofs', { p_now: new Date().toISOString() }).then((rows) => rows.filter((r) => r.entry_id === e.id));
    await caption(picture, 'Þriðji texti');
    const second = await build(tenant);
    const late = { p_site_id: siteId, p_entry_id: e.id, p_claimed_at: claim!.claimed_at, p_release_id: claim!.release_id, p_content_hash: claim!.content_hash, p_outcome: 'confirmed', p_error: null, p_now: new Date().toISOString() };
    expect(await admin('worker_record_proof', late)).toEqual([]);
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ status: 'pending', attempts: 0, release_number: second });

    site.override = null;
    await checkProofs(createAdminClient(), fast);
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ status: 'confirmed', release_number: second, content_hash: hashIn(site.rendered(), e.id) });
  });

  it('a tenant without an active site gets no proof, and a site connected later only what changes from then on', async () => {
    const tenant = await newTenant();
    const before = await publish(tenant, 'event', { title: 'Á undan vefnum' });
    expect(await ownerQuery('select 1 from cms.site_entry_proofs where tenant_id = $1', [tenant.id])).toEqual([]);
    const { siteId } = await connect(tenant);
    const after = await publish(tenant, 'event', { title: 'Eftir' });
    expect([...(await proofs(siteId)).keys()]).toEqual([after.id]);
    expect((await proofs(siteId)).has(before.id)).toBe(false);
  });
});

describe('a manual order', () => {
  it('a move is proven on the declared page, and not by a page that shows the old order', async () => {
    const { tenant, site, siteId } = await withSite();
    const cards: Entry[] = [];
    for (const title of ['Eitt', 'Tvö', 'Þrjú']) cards.push(await publish(tenant, 'card', { title }));
    await sweep(fast);
    expect(await orderProof(siteId)).toMatchObject({ status: 'confirmed', release_number: await latest(tenant.id) });
    const [one, two, three] = cards as [Entry, Entry, Entry];

    // Newest first until moved: three, two, one.
    await rpc('move_entry', { p_entry_id: one.id, p_target_id: three.id, p_place: 'before' });
    const number = await build(tenant);
    const version = (await ownerQuery<{ version: number }>(`select version from cms.type_orders where tenant_id = $1 and type = 'card'`, [tenant.id]))[0]!.version;
    expect(await orderProof(siteId)).toMatchObject({ status: 'pending', release_number: number, order_version: version, pages: [{ path: '/spjold', ids: [one.id, three.id, two.id] }] });
    // No entry's record changed, so no entry's proof did.
    expect(await about(siteId, number)).toEqual([]);

    const shown = (ids: string[]) => html('', ids.map((id) => entryMarker(id, 'h')).join(''));
    site.override = (path) => (path === '/spjold' ? { status: 200, html: shown([three.id, two.id, one.id]) } : undefined);
    await sweep(miss);
    expect(await orderProof(siteId)).toMatchObject({ status: 'pending', attempts: 1, last_error: { code: 'live_not_confirmed', failures: [{ path: '/spjold', reason: 'order_differs' }] } });
    site.override = null;
    await sweep({ ...fast, now: () => Date.now() + 2 * MINUTE });
    // The release that read the move is proven on the retry. No release follows it: the move is in
    // what it read, and since the cleanup the selection has no margin over the audit log that listed
    // the tenant once more.
    expect(await latest(tenant.id)).toBe(number);
    const proven = { status: 'confirmed', order_version: version, pages: [{ path: '/spjold', ids: [one.id, three.id, two.id] }] };
    expect(await orderProof(siteId)).toMatchObject({ ...proven, release_number: number });

    // A release that changes neither the order nor the list keeps the proof, and the row follows it.
    await publish(tenant, 'event', { title: 'Óskylt' });
    const next = await latest(tenant.id);
    expect(next).toBeGreaterThan(number);
    expect(await orderProof(siteId)).toMatchObject({ ...proven, release_number: next });
  });
});

describe('in shadow', () => {
  /** The admin client with every function of the proofs answering `error`, as a database without them does. */
  const without = (error: { code: string; message: string }) =>
    new Proxy(createAdminClient(), {
      get(target, property, receiver) {
        if (property !== 'rpc') return Reflect.get(target, property, receiver) as unknown;
        return (fn: string, args: Record<string, unknown>) => (/proof|releases_to_open|second_look/.test(fn) ? Promise.resolve({ data: null, error, status: 404 }) : target.rpc(fn, args));
      },
    });

  it.each([
    ['missing', { code: 'PGRST202', message: 'Could not find the function' }],
    ['failing', { code: 'XX000', message: 'broken' }],
  ])('the functions %s: a publish is as it is today, and so is what the editor sees', async (_name, error) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const record = async (tenant: Tenant, siteId: string, e: Entry) => ({
      delivery: await ownerQuery('select notify_status, notify_attempts, live_status, last_error, next_attempt_at from cms.site_deliveries where site_id = $1', [siteId]),
      request: await ownerQuery('select status, error, release_id is not null as released from cms.publish_requests where entry_id = $1', [e.id]),
      release: await ownerQuery('select status, error from cms.releases where tenant_id = $1', [tenant.id]),
      alerts: await ownerQuery(`select action from cms.audit_log where tenant_id = $1 and action like 'system.alert.%'`, [tenant.id]),
      status: (await editor.schema('api').from('publication_status').select('status, sites_live_ok, sites_not_confirmed, live_retrying, retries_exhausted').eq('entry_id', e.id)).data,
    });
    const run = async (db: SupabaseClient | undefined) => {
      const { tenant, siteId } = await withSite();
      const e = await draft(tenant, 'event', { title: 'Eins' });
      await commit(e);
      await build(tenant, { ...fast, ...(db ? { db: db as never } : {}) });
      if (db) {
        await openLostProofs(db as never, fast);
        await checkProofs(db as never, fast);
      }
      return { records: await record(tenant, siteId, e), proofs: (await proofs(siteId)).size };
    };
    const today = await run(undefined);
    const broken = await run(without(error) as unknown as SupabaseClient);
    expect(today.proofs).toBe(1);
    expect(broken.proofs).toBe(0);
    expect(broken.records).toEqual(today.records);
    expect(today.records.alerts).toEqual([]);
  });

  it('checks that run out end unconfirmed, with no alert and nothing sent to the site', { timeout: 300_000 }, async () => {
    const { tenant, site, siteId } = await withSite();
    const picture = await photo(tenant);
    const e = await publish(tenant, 'event', withPhoto('Mynd', picture));
    await caption(picture, 'Nýr');
    await build(tenant);
    const sent = site.requests.filter((r) => r.method === 'POST').length;
    site.override = () => ({ status: 500, html: '' });
    let now = Date.now();
    for (let i = 0; i < 10; i++) {
      await checkProofs(createAdminClient(), { ...miss, now: () => now });
      now = (await proofs(siteId)).get(e.id)!.next_attempt_at?.getTime() ?? now;
    }
    expect((await proofs(siteId)).get(e.id)).toMatchObject({ status: 'unconfirmed', attempts: 10 });
    expect(site.requests.filter((r) => r.method === 'POST').length).toBe(sent);
    expect(await ownerQuery(`select action from cms.audit_log where tenant_id = $1 and action like 'system.alert.%'`, [tenant.id])).toEqual([]);
  });
});

describe('several workers at once', () => {
  it('two sweeps check each proof once', async () => {
    const { tenant, siteId } = await withSite();
    const picture = await photo(tenant);
    const users = [await publish(tenant, 'event', withPhoto('A', picture)), await publish(tenant, 'event', withPhoto('B', picture)), await publish(tenant, 'event', withPhoto('C', picture))];
    await caption(picture, 'Nýr');
    await build(tenant);
    await Promise.all([checkProofs(createAdminClient(), fast), checkProofs(createAdminClient(), fast)]);
    const now = await proofs(siteId);
    expect(users.map((u) => [now.get(u.id)!.status, now.get(u.id)!.attempts])).toEqual(users.map(() => ['confirmed', 1]));
  });

  /** Makes `first` the last row of the table's own order, so that a plan that reads it unordered meets it last. */
  async function moveLast(table: string, key: string, first: string, rest: string[], where = 'true') {
    const isLast = async () =>
      (await ownerQuery<{ last: boolean }>(`select (select ctid from ${table} where ${key} = $1 and ${where}) > all (select ctid from ${table} where ${key} = any($2::uuid[]) and ${where}) as last`, [first, rest]))[0]!.last;
    // Every row again, the first one last. An older snapshot held open keeps the space of the replaced
    // row versions from being used again, so each new one lands after the one before it.
    const snapshot = await pgAs('owner');
    try {
      await snapshot.query('set transaction isolation level repeatable read');
      await snapshot.query('select 1 from cms.tenants limit 1');
      for (let i = 0; i < 100 && !(await isLast()); i++) {
        for (const id of [...rest, first]) await ownerQuery(`update ${table} set tenant_id = tenant_id where ${key} = $1 and ${where}`, [id]);
      }
    } finally {
      await closeClient(snapshot);
    }
    expect(await isLast()).toBe(true);
  }
  /** A worker's session that may only read tables in their own order: the plan that deadlocks. */
  async function plainWorker() {
    const worker = await pgAs('service');
    for (const path of ['indexscan', 'bitmapscan', 'mergejoin']) await worker.query(`set local enable_${path} = off`);
    return worker;
  }
  async function threeEntries() {
    const { tenant, siteId } = await withSite();
    const entries = [await draft(tenant, 'event', { title: 'A' }), await draft(tenant, 'event', { title: 'B' }), await draft(tenant, 'event', { title: 'C' })];
    for (const e of entries) await commit(e);
    const number = await build(tenant);
    const releaseId = (await ownerQuery<{ id: string }>('select id from cms.releases where tenant_id = $1 and number = $2', [tenant.id, number]))[0]!.id;
    const [first, ...rest] = entries.map((e) => e.id).sort() as [string, ...string[]];
    return { siteId, releaseId, first, rest };
  }
  type Statement = { sql: string; args: unknown[] };
  /**
   * Blocks `call` on the one row `hold` locks, and requires every later row (`free`, nowait) to be
   * unlocked meanwhile. `unordered` is the control: the same rows locked in no order, or another, must
   * be caught holding a later one, or the arrangement would show nothing about `call`.
   */
  async function locksInOrder(hold: Statement, unordered: Statement, call: Statement, free: Statement) {
    await expect(whileBlocked(hold, unordered, free)).rejects.toThrow('could not obtain lock');
    await whileBlocked(hold, call, free);
  }
  async function whileBlocked(hold: Statement, call: Statement, free: Statement) {
    const holder = await pgAs('owner');
    const worker = await plainWorker();
    const other = await pgAs('owner');
    try {
      await holder.query(hold.sql, hold.args);
      const running = worker.query(call.sql, call.args);
      await expectBlocked(worker);
      try {
        await other.query(free.sql, free.args); // fails if the worker holds one
      } finally {
        await other.query('rollback');
        await holder.query('rollback');
        await running;
      }
      await worker.query('commit');
    } finally {
      for (const c of [holder, worker, other]) await closeClient(c);
    }
  }

  it('a delivery’s outcomes lock a site’s proofs in entry order', async () => {
    const { siteId, releaseId, first, rest } = await threeEntries();
    const here = `site_id = '${siteId}'`;
    await ownerQuery(`update cms.site_entry_proofs set status = 'pending', proven_by = null, second_due_at = null where ${here}`);
    await moveLast('cms.site_entry_proofs', 'entry_id', first, rest, here);
    const results = [first, ...rest].map((id) => ({ entry_id: id, outcome: 'missed', content_hash: null, error: null }));
    await locksInOrder(
      { sql: `select 1 from cms.site_entry_proofs where entry_id = $1 and ${here} for update`, args: [first] },
      { sql: `select 1 from cms.site_entry_proofs where entry_id = any($1::uuid[]) and ${here} for no key update`, args: [[first, ...rest]] },
      { sql: 'select * from api.worker_record_delivery_proofs($1, $2, $3, now())', args: [releaseId, siteId, JSON.stringify(results)] },
      { sql: `select 1 from cms.site_entry_proofs where entry_id = any($1::uuid[]) and ${here} for update nowait`, args: [rest] },
    );
  });

  it('opening locks the entries in id order', async () => {
    const { siteId, releaseId, first, rest } = await threeEntries();
    const here = `site_id = '${siteId}'`;
    // The rows as an older release left them, so that opening has something to move forward.
    await ownerQuery(`update cms.site_entry_proofs set release_number = 0 where ${here}`);
    await moveLast('cms.entries', 'id', first, rest);
    await moveLast('cms.release_changes', 'entry_id', first, rest, `release_id = '${releaseId}'`);
    const open = { sql: `select * from api.worker_open_proofs($1, '[]', '[]')`, args: [releaseId] };
    await locksInOrder(
      { sql: 'select 1 from cms.entries where id = $1 for update', args: [first] },
      { sql: 'select 1 from cms.entries where id = any($1::uuid[]) for key share', args: [[first, ...rest]] },
      open,
      { sql: 'select 1 from cms.entries where id = any($1::uuid[]) for update nowait', args: [rest] },
    );

  });

  it('and then writes the proofs by site and entry, as a delivery’s outcomes lock them', async () => {
    const { tenant, siteId: one } = await withSite();
    const { siteId: two } = await connect(tenant);
    const entries = [await draft(tenant, 'event', { title: 'A' }), await draft(tenant, 'event', { title: 'B' })];
    for (const e of entries) await commit(e);
    const number = await build(tenant);
    const releaseId = (await ownerQuery<{ id: string }>('select id from cms.releases where tenant_id = $1 and number = $2', [tenant.id, number]))[0]!.id;
    const [siteA, siteB] = [one, two].sort() as [string, string];
    const [first, second] = entries.map((e) => e.id).sort() as [string, string];
    await ownerQuery('update cms.site_entry_proofs set release_number = 0 where tenant_id = $1', [tenant.id]);
    // The entries are locked entry by entry, with both sites of one before the next: written in that
    // order, the first entry's proof on site B would be held while the second's on site A is waited for.
    await locksInOrder(
      { sql: 'select 1 from cms.site_entry_proofs where site_id = $1 and entry_id = $2 for update', args: [siteA, second] },
      { sql: 'select 1 from cms.site_entry_proofs where tenant_id = $1 order by entry_id, site_id for no key update', args: [tenant.id] },
      { sql: `select * from api.worker_open_proofs($1, '[]', '[]')`, args: [releaseId] },
      { sql: 'select 1 from cms.site_entry_proofs where site_id = $1 and entry_id = $2 for update nowait', args: [siteB, first] },
    );
  });

  it('a claim passes over a row that is held, and an editor reads the proofs of their own tenants only', async () => {
    const { siteId, first, rest } = await threeEntries();
    await ownerQuery(`update cms.site_entry_proofs set status = 'pending', proven_by = null, second_due_at = null where site_id = $1`, [siteId]);
    const holder = await pgAs('owner');
    try {
      await holder.query('select 1 from cms.site_entry_proofs where site_id = $1 and entry_id = $2 for update', [siteId, first]);
      const claimed = await withTx('service', async (c) => (await c.query('select entry_id from api.worker_claim_proofs(now(), 100) where site_id = $1 and kind = \'entry\'', [siteId])).rows);
      expect(claimed.map((r: { entry_id: string }) => r.entry_id).sort()).toEqual(rest);
    } finally {
      await closeClient(holder);
    }
    const seen = (as: 'editor_demo' | 'editor_labak') => withTx(as, async (c) => (await c.query('select 1 from cms.site_entry_proofs where site_id = $1', [siteId])).rowCount);
    expect([await seen('editor_demo'), await seen('editor_labak')]).toEqual([3, 0]);
  });
});
