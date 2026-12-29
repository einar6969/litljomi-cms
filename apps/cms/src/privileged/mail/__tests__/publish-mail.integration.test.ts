// The publish mails against the local stack (SV-04; decision 113.3; migration 20261229120000_editor_mail;
// architecture §7.4): the real worker publishes to a site that does or does not show the entry, the real
// sweep runs with its clock moved forward, and the mails are read back from the stack's Mailpit. As
// send-again.integration.test.ts: a tenant of its own per test, with a module registered for the run
// only, and a site that renders whatever the tenant's pointer names. The switch `publish_mail` gets a
// row for that tenant alone. What the database refuses is in 142_editor_mail.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineModule, defineType, text, type ModuleManifest, type SiteEntry } from '@litljomi/cms-schema';
import { mailsTo, sleep, type MailMessage } from '../../../../../../tests/integration/src/auth-api.ts';
import { editorClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env, stack } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, closeClient, expectBlocked, ownerQuery, pgAs } from '../../../../../../tests/integration/src/sql.ts';
import { displayState, PUBLICATION_STATUS_COLUMNS, type PublicationStatusRow } from '@/editor/publish/status';
import { modules } from '@/modules/registry';
import { t } from '@/i18n/is';
import { createAdminClient } from '../../admin-client';
import { alertEmailConfig } from '../../worker/alert-email';
import { processAndDeliver, sweep } from '../../worker/pipeline';
import { startBundleSite, type BundleSite } from '../../worker/__tests__/bundle-site';
import { sendDueMails } from '../due';

const fast = { pollMs: 50, timeoutMs: 1_500 };
const miss = { pollMs: 50, timeoutMs: 300 };
const SECRET = 'publish-mail-secret';
const MINUTE = 60_000;
const ME = PERSONAS.editor_demo;
const UNCONFIRMED = 'Vefurinn hefur ekki staðfest birtinguna';
const RESOLVED = 'Vefurinn hefur staðfest birtinguna';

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
  await ownerQuery(`delete from cms.feature_switches where feature = 'publish_mail'`);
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

type Tenant = { id: string; slug: string; site: BundleSite; siteId: string };
/** A tenant with its site and one entry that stays published, so that the list page always answers. `mail`: the switch on. */
async function start({ mail = true } = {}): Promise<Tenant> {
  const slug = `pm-${randomUUID().slice(0, 8)}`;
  const module = moduleFor(slug);
  modules.push(module);
  registered.push(module);
  const id = await admin<string>('admin_create_tenant', { p_slug: slug, p_name: `Vefur ${slug}` });
  tenants.push(id);
  await admin('admin_add_membership', { p_tenant_id: id, p_user_id: ME.id });
  const site = await startBundleSite(module, SECRET);
  sites.push(site);
  const siteId = await admin<string>('admin_create_site', { p_tenant_id: id, p_base_url: site.origin, p_revalidate_url: `${site.origin}/api/cms/revalidate`, p_preview_url: null, p_webhook_secret: SECRET });
  if (mail) await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', $1)`, [id]);
  const tenant = { id, slug, site, siteId };
  await publish(tenant, `Stendur ${slug}`);
  return tenant;
}

type Entry = { id: string; slug: string; version: number; title: string; request: string };
type Options = Parameters<typeof processAndDeliver>[1];
const save = (id: string, version: number, title: string) =>
  rpc<number>('save_draft', { p_entry_id: id, p_expected_version: version, p_data: { title }, p_schema_version: 1, p_title: title, p_sort_at: null });
/** Publishes a new entry under a title of its own, which is how its mails are found. */
async function publish(tenant: Tenant, title: string, options: Options = fast): Promise<Entry> {
  const slug = `v-${randomUUID().slice(0, 8)}`;
  const id = await rpc<string>('create_entry', { p_tenant_id: tenant.id, p_type: 'event', p_slug: slug });
  const version = await save(id, 1, title);
  const request = await rpc<string>('request_publish', { p_entry_id: id, p_expected_draft_version: version });
  await processAndDeliver(request, options);
  return { id, slug, version, title, request };
}
const page = (e: Entry) => `/vidburdir/${e.slug}`;
/** The site stops showing the entry's own page: its publish is then delivered and never confirmed. */
const hide = (tenant: Tenant, slug?: string) => {
  tenant.site.override = (path) => (slug === undefined ? path.startsWith('/vidburdir/') : path === `/vidburdir/${slug}`) ? { status: 500, html: '' } : undefined;
};
async function label(e: Entry): Promise<string> {
  const { data, error } = await editor.schema('api').from('publication_status').select(PUBLICATION_STATUS_COLUMNS).eq('entry_id', e.id).single();
  if (error) throw error;
  return displayState(data as unknown as PublicationStatusRow).label;
}
/** The mails about an entry, in Mailpit now: every one that names its title. */
const mailsAbout = async (e: Entry): Promise<MailMessage[]> => (await mailsTo(ME.email)).filter((m) => m.Text.includes(`„${e.title}“`));
const subjectsAbout = async (e: Entry) => (await mailsAbout(e)).map((m) => m.Subject).sort();
/** Waits up to 10 s for n mails about an entry. */
async function waitAbout(e: Entry, n: number): Promise<MailMessage[]> {
  for (let i = 0; i < 40; i++) {
    const found = await mailsAbout(e);
    if (found.length >= n) return found;
    await sleep(250);
  }
  throw new Error(`fewer than ${n} mails about „${e.title}“`);
}
/** The mail record of a publish: no address, subject or text is in it to read. */
const record = (e: Entry) =>
  ownerQuery<{ kind: string; state: string; attempts: number; user_id: string; tenant_id: string }>(
    'select kind, state, attempts, user_id, tenant_id from cms.editor_mails where subject_id = $1 order by kind',
    [e.request],
  );
const title = () => `Opnun ${randomUUID().slice(0, 8)}`;

describe('a publish the site does not confirm', () => {
  it('gets exactly one mail, after its hour and not before, which names the entry and the site and leads to the entry', async () => {
    const tenant = await start();
    hide(tenant);
    const t0 = Date.now();
    const e = await publish(tenant, title(), { ...miss, now: () => t0 });
    expect(await label(e)).toBe(t.publish.notConfirmedRetrying);

    await sweep({ ...miss, now: () => t0 + 59 * MINUTE });
    await sleep(500);
    expect(await mailsAbout(e)).toEqual([]);
    expect(await record(e)).toEqual([]);

    await sweep({ ...miss, now: () => t0 + 61 * MINUTE });
    const [mail, ...more] = await waitAbout(e, 1);
    expect(more).toEqual([]);
    expect(mail!.Subject).toBe(UNCONFIRMED);
    expect(mail!.To.map((to) => to.Address)).toEqual([ME.email]);
    expect(mail!.Text).toContain(`Þú baðst um að birta „${e.title}“ á vefnum Vefur ${tenant.slug}, en vefurinn hefur ekki enn staðfest að færslan hafi birst þar.`);
    expect(mail!.Text).toContain(`${stack.cmsUrl}/t/${tenant.slug}/event/${e.id}`);
    expect(mail!.HTML).toContain(`href="${stack.cmsUrl}/t/${tenant.slug}/event/${e.id}"`);
    expect(await record(e)).toEqual([{ kind: 'publish_unconfirmed', state: 'sent', attempts: 1, user_id: ME.id, tenant_id: tenant.id }]);

    // However often the sweep runs afterwards, while the site still does not confirm it.
    for (const minutes of [62, 75, 130, 400]) await sweep({ ...miss, now: () => t0 + minutes * MINUTE });
    await sleep(500);
    expect(await subjectsAbout(e)).toEqual([UNCONFIRMED]);
    expect((await record(e)).map((r) => r.kind)).toEqual(['publish_unconfirmed']);
  });

  it('gets a second mail when the site then confirms it, once', async () => {
    const tenant = await start();
    hide(tenant);
    const t0 = Date.now();
    const e = await publish(tenant, title(), { ...miss, now: () => t0 });
    await sweep({ ...miss, now: () => t0 + 61 * MINUTE });
    expect(await subjectsAbout(e)).toEqual([UNCONFIRMED]);

    tenant.site.override = null;
    // The same sweep that confirms the delivery sends the mail: its mail step is its last.
    await sweep({ ...fast, now: () => t0 + 125 * MINUTE });
    expect(await label(e)).toBe(t.publish.live);
    const resolved = (await waitAbout(e, 2)).find((m) => m.Subject === RESOLVED)!;
    expect(resolved.Text).toContain(`Vefurinn Vefur ${tenant.slug} hefur nú staðfest birtinguna á „${e.title}“. Þú þarft ekkert að gera.`);
    expect(await record(e)).toEqual([
      { kind: 'publish_resolved', state: 'sent', attempts: 1, user_id: ME.id, tenant_id: tenant.id },
      { kind: 'publish_unconfirmed', state: 'sent', attempts: 1, user_id: ME.id, tenant_id: tenant.id },
    ]);

    for (const minutes of [126, 200]) await sweep({ ...fast, now: () => t0 + minutes * MINUTE });
    await sleep(500);
    expect(await subjectsAbout(e)).toEqual([RESOLVED, UNCONFIRMED].sort());
  });

  it('gets none once the entry is withdrawn before the hour, and none of its withdrawal', async () => {
    const tenant = await start();
    hide(tenant);
    const t0 = Date.now();
    const e = await publish(tenant, title(), { ...miss, now: () => t0 });
    await processAndDeliver(await rpc<string>('request_unpublish', { p_entry_id: e.id }), { ...miss, now: () => t0 });
    for (const minutes of [61, 90]) await sweep({ ...miss, now: () => t0 + minutes * MINUTE });
    await sleep(500);
    expect(await mailsAbout(e)).toEqual([]);
    expect(await record(e)).toEqual([]);
  });

  it('whose first mail went out gets no second once a newer publish of the entry replaced it', async () => {
    const tenant = await start();
    hide(tenant);
    const t0 = Date.now();
    const e = await publish(tenant, title(), { ...miss, now: () => t0 });
    await sweep({ ...miss, now: () => t0 + 61 * MINUTE });
    expect(await subjectsAbout(e)).toEqual([UNCONFIRMED]);

    // The editor comes back, changes the entry and publishes again; the site now shows it.
    tenant.site.override = null;
    const version = await save(e.id, e.version, e.title);
    const again = await rpc<string>('request_publish', { p_entry_id: e.id, p_expected_draft_version: version });
    await processAndDeliver(again, fast);
    expect(await label(e)).toBe(t.publish.live);
    for (const minutes of [62, 130]) await sweep({ ...fast, now: () => t0 + minutes * MINUTE });
    await sleep(500);
    expect(await subjectsAbout(e)).toEqual([UNCONFIRMED]);
    expect((await ownerQuery('select 1 from cms.editor_mails where subject_id = $1', [again])).length).toBe(0);
  });
});

describe('no mail', () => {
  it('for a publish the site confirmed within its hour', async () => {
    const tenant = await start();
    const t0 = Date.now();
    const e = await publish(tenant, title(), { ...fast, now: () => t0 });
    expect(await label(e)).toBe(t.publish.live);
    for (const minutes of [61, 120]) await sweep({ ...fast, now: () => t0 + minutes * MINUTE });
    await sleep(500);
    expect(await mailsAbout(e)).toEqual([]);
    expect(await record(e)).toEqual([]);
  });

  it('while the switch is off for the tenant: the database lists nothing and claims nothing', async () => {
    const tenant = await start({ mail: false });
    hide(tenant);
    const t0 = Date.now();
    const e = await publish(tenant, title(), { ...miss, now: () => t0 });
    await sweep({ ...miss, now: () => t0 + 61 * MINUTE });
    await sleep(500);
    expect(await mailsAbout(e)).toEqual([]);
    expect(await admin('editor_mail_claim', { p_kind: 'publish_unconfirmed', p_subject_id: e.request, p_now: new Date(t0 + 61 * MINUTE).toISOString() })).toEqual({ result: 'feature_off' });
    expect(await record(e)).toEqual([]);
  });

  it('to an editor who no longer edits the tenant', async () => {
    const tenant = await start();
    hide(tenant);
    const t0 = Date.now();
    const e = await publish(tenant, title(), { ...miss, now: () => t0 });
    await ownerQuery('delete from cms.memberships where tenant_id = $1 and user_id = $2', [tenant.id, ME.id]);
    await sweep({ ...miss, now: () => t0 + 61 * MINUTE });
    await sleep(500);
    expect(await mailsAbout(e)).toEqual([]);
    expect(await admin('editor_mail_claim', { p_kind: 'publish_unconfirmed', p_subject_id: e.request, p_now: new Date(t0 + 61 * MINUTE).toISOString() })).toEqual({ result: 'not_member' });
    expect(await record(e)).toEqual([]);
  });

  it('without the SMTP settings: nothing is claimed, so the mail goes out once they are there', async () => {
    const tenant = await start();
    hide(tenant);
    const t0 = Date.now();
    const e = await publish(tenant, title(), { ...miss, now: () => t0 });
    vi.stubEnv('CMS_ALERT_SMTP_HOST', '');
    await sweep({ ...miss, now: () => t0 + 61 * MINUTE });
    expect(await record(e)).toEqual([]);
    vi.stubEnv('CMS_ALERT_SMTP_HOST', '127.0.0.1');
    await sweep({ ...miss, now: () => t0 + 62 * MINUTE });
    await waitAbout(e, 1);
    expect(await subjectsAbout(e)).toEqual([UNCONFIRMED]);
  });
});

describe('two claims of one mail at once', () => {
  const CLAIM = `select api.editor_mail_claim('publish_unconfirmed', $1, now()) ->> 'result' as result`;

  it('the second waits for the first and then gets nothing; had the first been undone, it would have been the one', async () => {
    const tenant = await start();
    const e = await publish(tenant, title());
    const [first, second] = [await pgAs('service'), await pgAs('service')];
    try {
      expect((await first.query(CLAIM, [e.request])).rows).toEqual([{ result: 'claimed' }]);
      const waiting = second.query(CLAIM, [e.request]);
      await expectBlocked(second);
      await first.query('rollback');
      expect((await waiting).rows).toEqual([{ result: 'claimed' }]);
      // Now for real: the second holds it, a third waits and gets nothing.
      const third = await pgAs('service');
      try {
        const late = third.query(CLAIM, [e.request]);
        await expectBlocked(third);
        await second.query('commit');
        expect((await late).rows).toEqual([{ result: 'duplicate' }]);
      } finally {
        await closeClient(third);
      }
    } finally {
      await closeClient(first);
      await closeClient(second);
    }
    expect(await record(e)).toMatchObject([{ kind: 'publish_unconfirmed', state: 'sending', attempts: 1 }]);
  });

  it('ten at once over the API: one is claimed, and two sweeps at once send one mail', async () => {
    const tenant = await start();
    hide(tenant);
    const t0 = Date.now();
    const [a, b] = [await publish(tenant, title(), { ...miss, now: () => t0 }), await publish(tenant, title(), { ...miss, now: () => t0 })];
    const now = new Date(t0 + 61 * MINUTE).toISOString();
    const answers = await Promise.all(Array.from({ length: 10 }, () => admin<{ result: string }>('editor_mail_claim', { p_kind: 'publish_unconfirmed', p_subject_id: a.request, p_now: now })));
    expect(answers.map((x) => x.result).sort()).toEqual(['claimed', ...Array<string>(9).fill('duplicate')]);
    expect(await record(a)).toHaveLength(1);

    const db = createAdminClient();
    await Promise.all([sendDueMails(db, { now: () => t0 + 61 * MINUTE }), sendDueMails(db, { now: () => t0 + 61 * MINUTE }), sendDueMails(db, { now: () => t0 + 61 * MINUTE })]);
    await waitAbout(b, 1);
    await sleep(500);
    expect(await subjectsAbout(b)).toEqual([UNCONFIRMED]);
    // The one claimed by hand above was never sent, and is never sent: its row stays `sending`.
    expect(await mailsAbout(a)).toEqual([]);
  });
});

describe('a mail that cannot be sent', () => {
  it('never fails the sweep, is tried three times in all, and then alerts the operator once, with no address', async () => {
    const tenant = await start();
    hide(tenant);
    const t0 = Date.now();
    const e = await publish(tenant, title(), { ...miss, now: () => t0 });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = createAdminClient();
    // The stack's SMTP at a port nothing listens on.
    const dead = () => ({ ...alertEmailConfig()!, port: 9 });
    const attempt = (minutes: number) => sendDueMails(db, { now: () => t0 + minutes * MINUTE, config: dead });

    await expect(attempt(61)).resolves.toBeUndefined();
    expect(await record(e)).toMatchObject([{ kind: 'publish_unconfirmed', state: 'failed', attempts: 1 }]);
    await attempt(70);
    expect(await record(e)).toMatchObject([{ state: 'failed', attempts: 1 }]);
    await attempt(71);
    expect(await record(e)).toMatchObject([{ state: 'failed', attempts: 2 }]);
    await attempt(90);
    expect(await record(e)).toMatchObject([{ state: 'failed', attempts: 2 }]);
    await attempt(91);
    expect(await record(e)).toMatchObject([{ state: 'failed', attempts: 3 }]);
    for (const minutes of [92, 150]) await attempt(minutes);
    expect(await record(e)).toMatchObject([{ state: 'failed', attempts: 3 }]);

    expect(await mailsAbout(e)).toEqual([]);
    const alerts = await ownerQuery<{ details: Record<string, unknown> }>(`select details from cms.audit_log where tenant_id = $1 and action = 'system.alert.editor_mail.failed'`, [tenant.id]);
    expect(alerts).toHaveLength(1);
    expect(Object.keys(alerts[0]!.details).sort()).toEqual(['attempts', 'code', 'kind', 'mailId', 'tenantId']);
    expect(JSON.stringify(alerts[0]!.details)).not.toContain('@');
    // The real sweep runs on, with the mail server back: the mail was given up on, and is not sent late.
    await sweep({ ...miss, now: () => t0 + 151 * MINUTE });
    await sleep(500);
    expect(await mailsAbout(e)).toEqual([]);
  });
});
