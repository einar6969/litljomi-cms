// The platform_admin persona's steps for apps/cms/e2e/console.spec.ts, and a throwaway account's for
// sign-in-sessions.spec.ts, on the LOCAL stack only
// (env.ts refuses any host that is not loopback). They need the secret key, which the browser tests
// never hold, so the spec starts this file with `node`. Each step prints one line of JSON, never the
// secret key, a password or a session (recovery-link prints a one-time link token and
// arrange-totp-admin a throwaway account's TOTP secret, see there):
//   reset             removes the persona's MFA factors and sessions, so a rerun enrols from nothing;
//   factors           counts its verified and unverified factors.
import { randomBytes, randomUUID } from 'node:crypto';
import { adminAuth, auth, brief, passwordSignIn, totp } from '../src/auth-api.ts';
import { DEMO_SITE, PERSONAS, PERSONA_PASSWORD, TENANT, type PersonaName } from '../src/fixtures.ts';
import { closeAll, ownerQuery, withTx } from '../src/sql.ts';
// Also: arrange-pages and clean-pages, the fixtures of console-pages.spec.ts (M4-05);
// arrange-email-change, address-of <id> and remove-user <id>, those of sign-in-sessions.spec.ts (M5-03);
// set-demo-site <on|off>, revoke-status-read and grant-status-read, those of the
// tenant overview's screenshots in design.spec.ts; recovery-link <persona>, the confirm page's link for
// auth.spec.ts (PW-03); invite-account, arrange-account and arrange-totp-admin, the accounts of
// password.spec.ts (PW-03); retire-singleton <type>, the first open of a singleton in design.spec.ts;
// arrange-workspace [slug], the tenant and the editor of workspace.spec.ts and introduction.spec.ts; supersede-publish <entry>, the
// overview's longest message in design.spec.ts; send-again <on|off>, the switch `send_again` for the demo
// tenant alone on the local stack, for „Reyna aftur“ in publish.spec.ts (stage 6);
// set-switch <slug>:<feature>:<on|off>, a tenant's row of
// stage 6's switches (stage6.spec.ts) or of the „Hjálp“ dialog's form (help-dialog.spec.ts);
// clear-help-requests <slug>, the tenant's record of requests for help, so that a rerun starts within the limits;
// clear-photo-requests <slug>, the tenant's photo requests (photo-request.spec.ts and e2e/look), for the same reason; look-stage6 <on|off> and age-file-change <asset>, the pictures of
// stage 6 (e2e/look): the workspace tenant's site and switches, and a change to a file five minutes old;
// look-history <json>, the pictures of stage 7 (e2e/look): a history and a diary with every kind of line;
// age-review <type>, a demo type nobody has changed or confirmed for 300 days, and demo-writes, how many
// publish requests and releases demo has, both for people.spec.ts; look-people <json|off>, the pictures of
// increment 8: a colleague, notes, changes, stale types and the trash on demo; arrange-links <json>, what the weekly
// link check would have found in a tenant (link-check.spec.ts and e2e/look): nothing is fetched.

const { id } = PERSONAS.platform_admin;
/** The workspace tenant's site for stage 6's pictures: a loopback address nothing listens at. */
const LOOK_SITE = 'http://127.0.0.1:9';

type Factor = { id: string; status: string };

async function listFactors(): Promise<Factor[]> {
  const user = await adminAuth(`/admin/users/${id}`, { method: 'GET' });
  if (user.status !== 200) throw new Error(`reading the admin answered ${user.status}`);
  return (user.json.factors ?? []) as Factor[];
}

const steps: Record<string, (arg?: string) => Promise<unknown>> = {
  async reset() {
    for (const factor of await listFactors()) {
      const removed = await adminAuth(`/admin/users/${id}/factors/${factor.id}`, { method: 'DELETE' });
      if (removed.status !== 200) throw new Error(`removing a factor answered ${removed.status}`);
    }
    await ownerQuery('delete from auth.sessions where user_id = $1', [id]);
    return { reset: true };
  },

  async factors() {
    const factors = await listFactors();
    const verified = factors.filter((factor) => factor.status === 'verified').length;
    return { verified, unverified: factors.length - verified };
  },

  // The fixtures of console-pages.spec.ts (M4-05): an active tenant with a site, a failed request,
  // a failed release and a failed delivery, and a suspended tenant with nothing. The suspended one is
  // named "paused", so only its status says "suspended". Rows of their own, so no seeded tenant
  // changes state. Rerunnable: it clears first.
  async 'arrange-pages'() {
    await steps['clean-pages']!();
    const [active] = await ownerQuery<{ id: string }>(
      `insert into cms.tenants (slug, name) values ('console-fixture', 'Console fixture') returning id`,
    );
    await ownerQuery(`insert into cms.tenants (slug, name, status) values ('console-paused', 'Console paused', 'suspended')`);
    const tenantId = active!.id;
    const [site] = await ownerQuery<{ id: string }>(
      `insert into cms.sites (tenant_id, base_url, revalidate_url, webhook_secret_ref)
       values ($1, 'http://localhost:3299/fixture', 'http://localhost:3299/fixture/revalidate', gen_random_uuid()) returning id`,
      [tenantId],
    );
    const [entry] = await ownerQuery<{ id: string }>(
      `insert into cms.entries (tenant_id, type, created_by) values ($1, 'news', $2) returning id`,
      [tenantId, PERSONAS.editor_labak.id],
    );
    const [release] = await ownerQuery<{ id: string }>(
      `insert into cms.releases (tenant_id, number, status, error) values ($1, 1, 'failed', $2) returning id`,
      [tenantId, { code: 'build_failed', step: 'previous_bundle' }],
    );
    await ownerQuery(
      `insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, status, error)
       values ($1, $2, 'publish', 1, $3, 'failed', $4)`,
      [tenantId, entry!.id, PERSONAS.editor_labak.id, { code: 'invalid_data' }],
    );
    await ownerQuery(
      `insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, last_error)
       values ($1, $2, $3, 'failed', 4, $4)`,
      [release!.id, site!.id, tenantId, { code: 'notify_failed', status: 500 }],
    );
    return { arranged: true };
  },

  async 'clean-pages'() {
    const ids = `(select id from cms.tenants where slug in ('console-fixture', 'console-paused'))`;
    for (const table of ['site_deliveries', 'publish_requests', 'releases', 'entries', 'sites']) {
      await ownerQuery(`delete from cms.${table} where tenant_id in ${ids}`);
    }
    // The audit events the fixture's inserts caused (triggers write them, §4.7).
    await ownerQuery(`delete from cms.audit_log where tenant_id in ${ids}`);
    await ownerQuery(`delete from cms.tenants where slug in ('console-fixture', 'console-paused')`);
    return { cleaned: true };
  },

  // The tenant overview without an active site (design.spec.ts). The seed turns the site on again
  // after a run killed in between (tests/integration/src/seed.ts).
  // The switch `send_again` (20261220100000_feature_switches.sql) for the demo tenant alone: on is its row,
  // off is none. Local stack only, as every step here.
  async 'send-again'(state) {
    if (state !== 'on' && state !== 'off') throw new Error('send-again takes on or off');
    await ownerQuery(`delete from cms.feature_switches where feature = 'send_again' and tenant_id = $1`, [TENANT.demo]);
    if (state === 'on') await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('send_again', $1)`, [TENANT.demo]);
    return { on: state === 'on' };
  },

  async 'set-demo-site'(state) {
    if (state !== 'on' && state !== 'off') throw new Error('set-demo-site needs on or off');
    const changed = await ownerQuery<{ active: boolean }>('update cms.sites set active = $3 where tenant_id = $1 and base_url = $2 returning active', [
      TENANT.demo,
      DEMO_SITE.baseUrl,
      state === 'on',
    ]);
    if (changed.length !== 1) throw new Error(`the demo tenant has ${changed.length} sites at its seeded address`);
    return { active: changed[0]!.active };
  },

  // A singleton type's page shows the opening step only while the type has no live entry (its first
  // open); after that it shows the entry. The demo tenant keeps its singletons between runs, and an
  // editor cannot put one in the trash, so design.spec.ts's shots of that step start from here: the
  // type's live singleton entry, if any, withdrawn and moved to the trash, as the integration tests
  // leave their own entries. The next open creates a new one.
  async 'retire-singleton'(type) {
    if (!type || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(type)) throw new Error('retire-singleton needs a type name');
    const retired = await ownerQuery<{ id: string }>(
      `update cms.entries set published_rev_id = null, published_draft_version = null, archived_at = now()
       where tenant_id = $1 and type = $2 and singleton and archived_at is null returning id`,
      [TENANT.demo, type],
    );
    return { retired: retired.length };
  },

  // The fixtures of workspace.spec.ts: the tenant whose module has a workspace, with no site, and an
  // editor of its own (the fixed personas stay editors of one tenant each). What an earlier run left in
  // its single pages and its projects is retired, so every run starts from nothing.
  async 'arrange-workspace'(slug = 'dld') {
    const email = slug === 'dld' ? 'editor-workspace@test.local' : `editor-workspace-${slug}@test.local`;
    await ownerQuery('insert into cms.tenants (slug, name) select $1, $1 where not exists (select 1 from cms.tenants where slug = $1)', [slug]);
    const [tenant] = await ownerQuery<{ id: string }>('select id from cms.tenants where slug = $1', [slug]);
    let [user] = await ownerQuery<{ id: string }>('select id from auth.users where email = $1', [email]);
    if (!user) {
      const created = await adminAuth('/admin/users', { body: { email, email_confirm: true, password: PERSONA_PASSWORD } });
      if (created.status !== 200) throw new Error(`creating the editor answered ${brief(created)}`);
      user = { id: created.json.id as string };
    }
    await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2) on conflict do nothing', [tenant!.id, user.id]);
    await ownerQuery('update cms.entries set published_rev_id = null, published_draft_version = null, archived_at = now() where tenant_id = $1 and archived_at is null', [tenant!.id]);
    // What the pictures of stage 6 turned on (look-stage6), should a run have been stopped before it turned it off.
    await ownerQuery('update cms.sites set active = false where tenant_id = $1 and base_url = $2', [tenant!.id, LOOK_SITE]);
    await ownerQuery(`delete from cms.feature_switches where tenant_id = $1 and feature in ('shared_releases', 'asset_undo')`, [tenant!.id]);
    return { email };
  },

  // A tenant's row of one of stage 6's switches, of the form in the „Hjálp“ dialog (SV-01), or of another feature. Only these,
  // and never a row for all tenants.
  async 'set-switch'(arg = '') {
    const [slug, feature, state] = arg.split(':');
    if (!slug || !['shared_releases', 'asset_undo', 'help_request', 'scheduled_withdrawal', 'scheduled_publishing', 'link_check', 'shared_preview', 'share_card', 'photo_request'].includes(feature ?? '') || (state !== 'on' && state !== 'off')) throw new Error('set-switch needs <slug>:<shared_releases|asset_undo|help_request|scheduled_withdrawal|scheduled_publishing|link_check|shared_preview|share_card|photo_request>:<on|off>');
    const [tenant] = await ownerQuery<{ id: string }>('select id from cms.tenants where slug = $1', [slug]);
    if (!tenant) throw new Error(`no tenant ${slug}`);
    await ownerQuery('delete from cms.feature_switches where tenant_id = $1 and feature = $2', [tenant.id, feature]);
    if (state === 'on') await ownerQuery('insert into cms.feature_switches (feature, tenant_id) values ($1, $2)', [feature, tenant.id]);
    return { [feature!]: state === 'on' };
  },

  // What the link check holds of a tenant, in place of what it held: each address with its entries, its state and since how many days.
  async 'arrange-links'(json = '') {
    const { slug, links } = JSON.parse(json) as { slug: string; links: { address: string; state: 'broken' | 'uncertain' | 'repaired'; entries: string[]; days: number }[] };
    const [tenant] = await ownerQuery<{ id: string }>('select id from cms.tenants where slug = $1', [slug]);
    if (!tenant) throw new Error(`no tenant ${slug}`);
    await ownerQuery('delete from cms.link_checks where tenant_id = $1', [tenant.id]);
    for (const { address, state, entries, days } of links) {
      await ownerQuery(
        `insert into cms.link_checks (tenant_id, address, entry_ids, state, last_status, first_failed_at, broken_at, repaired_at, last_checked_at)
         select $1, $2, $3::uuid[], case $4 when 'repaired' then 'works' else $4 end, case $4 when 'broken' then 404 when 'repaired' then 200 end,
                case $4 when 'broken' then at end, case $4 when 'broken' then at + interval '20 hours' end, case $4 when 'repaired' then at end, at
         from (select now() - make_interval(days => $5) as at) x`,
        [tenant.id, address, entries, state, days],
      );
    }
    return { arranged: links.length };
  },

  // The record of a tenant's requests for help and their receipts (cms.editor_mails), on the local stack:
  // the limits count it for an hour and a day, so a spec that sends requests clears it first.
  async 'clear-help-requests'(slug = '') {
    const [tenant] = await ownerQuery<{ id: string }>('select id from cms.tenants where slug = $1', [slug]);
    if (!tenant) throw new Error(`no tenant ${slug}`);
    const removed = await ownerQuery(`delete from cms.editor_mails where tenant_id = $1 and kind in ('help_request', 'help_receipt') returning id`, [tenant.id]);
    return { cleared: removed.length };
  },

  // A tenant's photo requests and what waits in them (MD-10), on the local stack: a photo that waits keeps its request for
  // thirty days, and a tenant has ten. The files are the sweep's to remove, since no place names them any more.
  async 'clear-photo-requests'(slug = '') {
    const removed = await ownerQuery('delete from cms.photo_requests where tenant_id = (select id from cms.tenants where slug = $1) returning id', [slug]);
    return { cleared: removed.length };
  },

  // The pictures of stage 6: the workspace tenant (dld) with an active site, so that what its published
  // entries use is followed to a site, and both switches. Nothing listens at the site's address, and no
  // release is built while it is on (the pictures only read); off, the site is inactive and the rows go.
  async 'look-stage6'(state) {
    if (state !== 'on' && state !== 'off') throw new Error('look-stage6 needs on or off');
    const [tenant] = await ownerQuery<{ id: string }>(`select id from cms.tenants where slug = 'dld'`);
    if (!tenant) throw new Error('no workspace tenant');
    await ownerQuery(`delete from cms.feature_switches where tenant_id = $1 and feature in ('shared_releases', 'asset_undo')`, [tenant.id]);
    if (state === 'off') {
      await ownerQuery('update cms.sites set active = false where tenant_id = $1 and base_url = $2', [tenant.id, LOOK_SITE]);
      return { on: false };
    }
    await ownerQuery(
      `insert into cms.sites (tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
       select $1, $2, $2 || '/api/cms/revalidate', gen_random_uuid(), true
       where not exists (select 1 from cms.sites where tenant_id = $1 and base_url = $2)`,
      [tenant.id, LOOK_SITE],
    );
    await ownerQuery('update cms.sites set active = true where tenant_id = $1 and base_url = $2', [tenant.id, LOOK_SITE]);
    await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', $1), ('asset_undo', $1)`, [tenant.id]);
    return { on: true };
  },

  // The pictures of stage 7 („Fyrri útgáfur“, „Virkni“): four projects of the workspace tenant (dld) with
  // a week's history by its editor, an editor with a name and an account of Litljómi's, delivered to the
  // site of look-stage6 and confirmed there: `clean` has nothing unpublished, `dirty` a draft the other
  // editor changed since, `refused` a newest publish that was refused, `waiting` one given up on. Beside
  // them, today's and yesterday's acts for the diary. Written past the triggers, which take the wall
  // clock. „off“ takes the releases and what names them away, so the worker never builds on them.
  async 'look-history'(arg = '') {
    const [tenant] = await ownerQuery<{ id: string }>(`select id from cms.tenants where slug = 'dld'`);
    if (!tenant) throw new Error('no workspace tenant');
    const clear = async () => {
      await withTx('owner', async (c) => {
        await c.query('set local session_replication_role = replica');
        await c.query(`delete from cms.publish_requests where tenant_id = $1 and release_id in (select id from cms.releases where tenant_id = $1 and bundle_path = 'look')`, [tenant.id]);
        await c.query(`delete from cms.site_deliveries where tenant_id = $1 and release_id in (select id from cms.releases where tenant_id = $1 and bundle_path = 'look')`, [tenant.id]);
        await c.query(`delete from cms.releases where tenant_id = $1 and bundle_path = 'look'`, [tenant.id]);
        // Published by the pictures alone: in the trash, as arrange-workspace leaves what it retires.
        await c.query(`update auth.users set raw_user_meta_data = raw_user_meta_data - 'full_name' where raw_user_meta_data ->> 'full_name' = 'Una Steinars'`);
        await c.query(`update cms.entries set published_rev_id = null, published_draft_version = null, archived_at = now() where tenant_id = $1 and slug like 'look-%'`, [tenant.id]);
        await c.query(`delete from cms.activity where tenant_id = $1 and at < now() - interval '1 hour' and ref ->> 'look' = 'true'`, [tenant.id]);
      });
    };
    await clear();
    if (arg === 'off') return { on: false };
    const { entries, others, assets, me } = JSON.parse(arg) as { entries: Record<'clean' | 'dirty' | 'refused' | 'waiting', string>; others: string[]; assets: string[]; me: string };

    const account = async (email: string, body: object): Promise<string> => {
      const [found] = await ownerQuery<{ id: string }>('select id from auth.users where email = $1', [email]);
      let id = found?.id;
      if (!id) {
        const created = await adminAuth('/admin/users', { body: { email, email_confirm: true, password: PERSONA_PASSWORD, ...body } });
        if (created.status !== 200) throw new Error(`creating the account answered ${brief(created)}`);
        id = created.json.id as string;
      }
      await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2) on conflict do nothing', [tenant.id, id]);
      return id;
    };
    const birkir = await account('look-birkir@test.local', { user_metadata: { full_name: 'Birkir Valsson' } });
    const litljomi = await account('look-litljomi@test.local', { user_metadata: { full_name: 'Starfsmaður' }, app_metadata: { litljomi_account: true } });

    const items = (values: unknown[]) => values.map((value, i) => ({ _key: `k${i}`, value }));
    const images = (ids: string[]) => items(ids.map((_ref) => ({ _ref, _kind: 'asset', alt: 'Hæðir og himinn' })));
    const body = (...paragraphs: string[]) => ({ type: 'doc', content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
    const texts = ['Húsið stendur við gömlu bryggjuna og snýr að sjónum.', 'Smíðin hófst í vor og fyrstu íbúarnir flytja inn í mars. Gengið er inn frá bryggjunni, um port sem opnast inn í garðinn.'];
    const on = (days: number, time: string) => {
      const at = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
      return `${at}T${time}Z`;
    };
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

    return withTx('owner', async (c) => {
      await c.query('set local session_replication_role = replica');
      const [site] = (await c.query<{ id: string }>('select id from cms.sites where tenant_id = $1 and base_url = $2 and active', [tenant.id, LOOK_SITE])).rows;
      if (!site) throw new Error('look-stage6 on comes first');
      let number = (await c.query<{ n: number }>('select coalesce(max(number), 0)::int as n from cms.releases where tenant_id = $1', [tenant.id])).rows[0]!.n;
      const release = async (at: string, live: 'ok' | 'given-up' = 'ok') => {
        number += 1;
        const [row] = (await c.query<{ id: string }>(
          `insert into cms.releases (tenant_id, number, status, bundle_path, created_at, delivered_at, cleaned_at) values ($1, $2, 'delivered', 'look', $3::timestamptz + interval '2 s', $3::timestamptz + interval '5 s', now()) returning id`,
          [tenant.id, number, at],
        )).rows;
        await c.query(
          `insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at, first_failed_at)
           values ($1, $2, $3, 'ok', 1, $4::timestamptz + interval '6 s', $5, case when $5 = 'ok' then $4::timestamptz + interval '20 s' end, case when $5 <> 'ok' then $4::timestamptz + interval '20 s' end)`,
          [row!.id, site.id, tenant.id, at, live === 'ok' ? 'ok' : 'not_confirmed'],
        );
        return row!.id;
      };
      const publish = async (entry: string, version: number, data: { title: string }, by: string, at: string, releaseId: string) => {
        const [rev] = (await c.query<{ id: string }>(
          `insert into cms.revisions (tenant_id, entry_id, draft_version, schema_version, data, title, requested_by, committed_at) values ($1, $2, $3, 1, $4, $5, $6, $7::timestamptz + interval '1 s') returning id`,
          [tenant.id, entry, version, data, data.title, by, at],
        )).rows;
        await c.query(
          `insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id, release_id) values ($1, $2, 'publish', $3, $4, $5, 'committed', $6, $7)`,
          [tenant.id, entry, version, by, at, rev!.id, releaseId],
        );
        await c.query(`update cms.entries set published_rev_id = $2, published_draft_version = $3, first_published_at = coalesce(first_published_at, $4), last_published_at = $4, slug = 'look-' || right(id::text, 12) where id = $1`, [entry, rev!.id, version, at]);
        return rev!.id;
      };
      const draft = (entry: string, version: number, data: { title: string }, by: string, at: string, same: boolean) =>
        c.query('update cms.drafts set version = $2, data = $3, title = $4, updated_by = $5, updated_at = $6, same_as_published = $7 where entry_id = $1', [entry, version, data, data.title, by, at, same]);
      const did = (kind: string, by: string, at: string, over: { entry?: string; asset?: string; ref?: object }) =>
        c.query(
          `insert into cms.activity (tenant_id, at, actor_id, kind, entry_id, asset_id, entry_type, ref) values ($1, $2, $3, $4, $5, $6, case when $5::uuid is null then null else 'project' end, $7)`,
          [tenant.id, at, by, kind, over.entry ?? null, over.asset ?? null, { look: 'true', ...over.ref }],
        );

      // The reader's name is the tenant's own editor's while the pictures are taken.
      await c.query(`update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}') || '{"full_name": "Una Steinars"}' where id = $1`, [me]);
      const titles = { clean: ['Bryggjuhús', 'Bryggjuhús á Sandeyri'], dirty: ['Hafnarhús', 'Hafnarhús í Vík'], refused: ['Vitahús', 'Vitahús á Nesi'], waiting: ['Naust', 'Naust við Voginn'] } as const;
      const gone = randomUUID();
      for (const [variant, entry] of Object.entries(entries) as [keyof typeof titles, string][]) {
        const first = { title: titles[variant][0], lead: 'Hús sem snýr að bryggjunni.', categories: items(['skipulag-utivist']), images: images(assets.slice(0, 4)), body: body(texts[0]!) };
        const named = { ...first, title: titles[variant][1], body: body('Húsið stendur við gömlu bryggjuna.') };
        const text = { ...named, body: body(texts[0]!, 'Íbúðirnar eru tólf.') };
        const pictures = { ...text, lead: 'Hús sem snýr að bryggjunni. Tólf íbúðir og sameiginlegt eldhús á jarðhæð.', images: images([...assets.slice(0, 4), assets[6]!, gone]), categories: items(['skipulag-utivist', 'samkeppnir']) };
        const now = { ...text, lead: 'Hús sem snýr að bryggjunni og skýlir fyrir norðanáttinni.' };
        const v = async (version: number, data: { title: string }, by: string, at: string) => publish(entry, version, data, by, at, await release(at));
        await v(1, first, me, on(6, '10:12:04'));
        await v(2, named, me, on(5, '18:16:10'));
        const restorable = await v(3, text, me, on(5, '18:18:31'));
        await v(4, text, me, on(5, '18:22:02'));
        await v(5, text, me, on(5, '18:28:47'));
        const down = on(4, '16:02:11');
        await c.query(
          `insert into cms.publish_requests (tenant_id, entry_id, action, requested_by, requested_at, status, release_id) values ($1, $2, 'unpublish', $3, $4, 'committed', $5)`,
          [tenant.id, entry, litljomi, down, await release(down)],
        );
        await v(6, text, me, on(3, '11:20:39'));
        await v(7, pictures, birkir, on(2, '16:31:08'));
        await did('draft.restored', birkir, on(2, '16:37:40'), { entry, ref: { revision_id: restorable, draft_version: 8 } });
        await v(8, text, birkir, on(2, '16:38:15'));
        await v(9, now, me, on(1, '13:58:22'));
        await v(10, now, me, on(1, '14:02:05'));
        const last = on(1, '14:03:51');
        await publish(entry, 11, now, me, last, await release(last, variant === 'waiting' ? 'given-up' : 'ok'));
        if (variant === 'dirty') await draft(entry, 12, { ...now, body: body(...texts), categories: items(['skipulag-utivist', 'honnun']) } as typeof now, birkir, ago(95), false);
        else await draft(entry, 11, now, me, last, true);
        if (variant === 'refused') {
          await c.query(
            `insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, error) values ($1, $2, 'publish', 11, $3, $4, 'superseded', '{"code": "superseded"}')`,
            [tenant.id, entry, me, ago(30)],
          );
        }
      }

      // The diary: one release of several entries, two of them again; and what the record holds.
      for (const [i, entry] of others.entries()) {
        const [row] = (await c.query<{ version: number; data: { title: string } }>('select version, data from cms.drafts where entry_id = $1', [entry])).rows;
        for (const minutes of i === 1 ? [132, 122] : [118 + i * 9]) await publish(entry, row!.version, row!.data, me, ago(minutes), await release(ago(minutes)));
      }
      for (const [i, asset] of assets.slice(1, 4).entries()) await did('asset.details_changed', birkir, ago(200 + i * 4), { asset, ref: { fields: ['caption', 'credit'], details_version: 2 } });
      await did('asset.details_changed', litljomi, on(1, '09:40:00'), { asset: assets[4]!, ref: { fields: ['default_alt'], details_version: 2 } });
      await did('entry.moved', me, on(1, '15:12:00'), { entry: others[0]! });
      await did('entry.trashed', me, on(1, '10:47:00'), { entry: others[0]! });
      await did('entry.untrashed', me, on(1, '10:52:00'), { entry: others[0]! });
      // One file of the older version is in the trash; another it names never existed here.
      await c.query('update cms.assets set archived_at = $2, trashed_by = $3 where id = $1', [assets[6]!, on(1, '12:00:00'), me]);
      return { on: true };
    });
  },

  // The pictures of notes and of who has an entry open (decision 117): on a project of the workspace tenant, notes by
  // its editor and by the other editor of look-history, one due today, two on fields and the oldest three months old;
  // that editor saved the draft last, yesterday, and has it open (for a day, where an open page counts for 90 seconds).
  // Written past the triggers, which take the wall clock and the session's own account.
  async 'look-notes'(arg = '') {
    const { entry, me } = JSON.parse(arg) as { entry: string; me: string };
    const [row] = await ownerQuery<{ tenant: string; birkir: string }>(
      `select e.tenant_id as tenant, u.id as birkir from cms.entries e join cms.tenants t on t.id = e.tenant_id and t.slug = 'dld', auth.users u where e.id = $1 and u.email = 'look-birkir@test.local'`,
      [entry],
    );
    if (!row) throw new Error('look-history comes first');
    const { tenant, birkir } = row;
    return withTx('owner', async (c) => {
      await c.query('set local session_replication_role = replica');
      const note = (by: string, days: number, text: string, over: { field?: string; due?: boolean } = {}) =>
        c.query(
          `insert into cms.entry_notes (tenant_id, entry_id, field, text, remind_on, author_id, written_at) values ($1, $2, $3, $4, case when $5 then current_date end, $6, now() - make_interval(days => $7))`,
          [tenant, entry, over.field ?? null, text, over.due === true, by, days],
        );
      await note(birkir, 91, 'Nefna alltaf hverfið í fyrstu setningu.', { field: 'lead' });
      await note(birkir, 12, 'Félagið heitir öðru nafni frá áramótum.', { field: 'facts' });
      await note(birkir, 1, 'Bíður eftir myndum frá ljósmyndara.');
      await note(me, 0, 'Athuga hvort nýju bekkirnir séu komnir.', { due: true });
      await c.query(`update cms.drafts set updated_by = $2, updated_at = (current_date - 1) + time '16:20' where entry_id = $1`, [entry, birkir]);
      await c.query('insert into cms.editor_visits (tenant_id, user_id) values ($1, $2), ($1, $3) on conflict do nothing', [tenant, birkir, me]);
      await c.query(`insert into cms.entry_presence (tenant_id, user_id, entry_id, seen_at) values ($1, $2, $3, now() + interval '1 day') on conflict (tenant_id, user_id, entry_id) do update set seen_at = excluded.seen_at`, [tenant, birkir, entry]);
      // An editor hears who has an entry open for 10 entries in ten minutes, and the pictures open more: this one is
      // among them, in a window that outlasts the run.
      await c.query(
        `insert into cms.presence_windows (tenant_id, user_id, began_at, asked) values ($1, $2, now() + interval '1 hour', array[$3::uuid])
         on conflict (tenant_id, user_id) do update set began_at = excluded.began_at, asked = excluded.asked`,
        [tenant, me, entry],
      );
      return { noted: true };
    });
  },

  // A change to a file's details made six minutes ago: the trigger that owns its time takes the wall
  // clock, so it is passed over for this one statement (the owner's, in its own transaction).
  async 'age-file-change'(assetId) {
    if (!assetId) throw new Error('age-file-change needs an asset id');
    const rows = await withTx('owner', async (c) => {
      await c.query('set local session_replication_role = replica');
      return (await c.query(`update cms.assets set details_changed_at = now() - interval '6 minutes' where id = $1 and details_pending_since is not null returning id`, [assetId])).rows;
    });
    if (rows.length !== 1) throw new Error('the file has no change waiting');
    return { aged: true };
  },

  // Decision 117 (people.spec.ts): a type of demo's that has gone stale. Its drafts are dated back past the
  // triggers that own their time (the owner's, in one transaction), and its confirmation goes.
  async 'age-review'(type) {
    if (!type || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(type)) throw new Error('age-review needs a type name');
    return withTx('owner', async (c) => {
      await c.query('set local session_replication_role = replica');
      const aged = await c.query(`update cms.drafts d set updated_at = now() - interval '300 days' from cms.entries e where e.id = d.entry_id and e.tenant_id = d.tenant_id and e.tenant_id = $1 and e.type = $2 returning d.entry_id`, [TENANT.demo, type]);
      await c.query('delete from cms.type_confirmations where tenant_id = $1 and type = $2', [TENANT.demo, type]);
      return { aged: aged.rows.length };
    });
  },

  // What „Allt er rétt“ must leave as it was (117.11).
  async 'demo-writes'() {
    const [row] = await ownerQuery<{ requests: number; releases: number }>(
      'select (select count(*)::int from cms.publish_requests where tenant_id = $1) as requests, (select count(*)::int from cms.releases where tenant_id = $1) as releases',
      [TENANT.demo],
    );
    return row!;
  },

  // The pictures of increment 8, on demo, for its fixed editor: a colleague who has changed `events` and every
  // partner since a visit long ago, a note with its day come on each of `events` and a plain one on the first,
  // partners and site info gone stale, and `trash` three days from being deleted. Off: the notes, the visit and
  // the colleague's membership go.
  async 'look-people'(arg) {
    if (!arg) throw new Error('look-people needs json or off');
    const me = PERSONAS.editor_demo.id;
    const email = 'look-colleague@test.local';
    let [colleague] = await ownerQuery<{ id: string }>('select id from auth.users where email = $1', [email]);
    if (!colleague) {
      const created = await adminAuth('/admin/users', { body: { email, email_confirm: true, password: PERSONA_PASSWORD, user_metadata: { full_name: 'Birkir Valsson' } } });
      if (created.status !== 200) throw new Error(`creating the colleague answered ${brief(created)}`);
      colleague = { id: created.json.id as string };
    }
    const by = colleague.id;
    await ownerQuery('delete from cms.entry_notes where tenant_id = $1 and author_id = $2', [TENANT.demo, by]);
    await ownerQuery('delete from cms.editor_visits where tenant_id = $1 and user_id = $2', [TENANT.demo, me]);
    await ownerQuery('delete from cms.memberships where tenant_id = $1 and user_id = $2', [TENANT.demo, by]);
    if (arg === 'off') return { on: false };
    const { events, waiting, trash } = JSON.parse(arg) as { events: string[]; waiting: string[]; trash: string };
    await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [TENANT.demo, by]);
    await steps['age-review']!('partner');
    await steps['age-review']!('site-info');
    return withTx('owner', async (c) => {
      await c.query('set local session_replication_role = replica');
      await c.query(`insert into cms.editor_visits (tenant_id, user_id, since, last_at) values ($1, $2, now() - interval '400 days', now())`, [TENANT.demo, me]);
      await c.query(`update cms.drafts d set updated_by = $2 from cms.entries e where e.id = d.entry_id and e.tenant_id = $1 and e.type = 'partner'`, [TENANT.demo, by]);
      const texts = ['Bíður eftir myndum frá ljósmyndara.', 'Athuga hvort dagskráin sé komin.', 'Staðfesta salinn við húsvörðinn áður en miðasalan opnar, og bæta svo við upplýsingum um aðgengi og bílastæði.', 'Senda boð á kórinn.'];
      for (const [i, entry] of events.entries()) {
        await c.query(`update cms.drafts set updated_by = $2, updated_at = now() - make_interval(hours => $3) where entry_id = $1`, [entry, by, i + 1]);
        await c.query(`insert into cms.entry_notes (tenant_id, entry_id, text, remind_on, author_id, written_at) values ($1, $2, $3, current_date - $4::int, $5, now() - interval '90 days')`, [TENANT.demo, entry, texts[(i + 1) % texts.length], i + 3, by]);
      }
      // `waiting`: published once and changed since by the reader, so they wait; the last of them, listed first, has a note.
      for (const [i, entry] of waiting.entries()) {
        const at = new Date(Date.now() - (waiting.length - i) * 60_000).toISOString();
        const [rev] = (await c.query<{ id: string }>(
          `insert into cms.revisions (tenant_id, entry_id, draft_version, schema_version, data, title, requested_by, committed_at) select tenant_id, entry_id, version, schema_version, data, title, $2, $3 from cms.drafts where entry_id = $1 returning id`,
          [entry, me, at],
        )).rows;
        await c.query('update cms.entries set published_rev_id = $2, published_draft_version = (select version from cms.drafts where entry_id = $1), first_published_at = $3, last_published_at = $3 where id = $1', [entry, rev!.id, at]);
        await c.query('update cms.drafts set version = version + 1, updated_by = $2, updated_at = $3, same_as_published = false where entry_id = $1', [entry, me, at]);
      }
      await c.query(`insert into cms.entry_notes (tenant_id, entry_id, text, author_id, written_at) values ($1, $2, $3, $4, now() - interval '1 day')`, [TENANT.demo, waiting.at(-1), texts[0], by]);
      await c.query(`update cms.entries set archived_at = now() - interval '27 days' where id = $1`, [trash]);
      return { on: true };
    });
  },

  // A real failed read for the overview, which reads on the server, where a browser route cannot
  // reach. The seed heals a run killed in between (tests/integration/src/seed.ts).
  async 'revoke-status-read'() {
    await ownerQuery('revoke select on api.publication_status from authenticated');
    return { revoked: true };
  },

  async 'grant-status-read'() {
    await ownerQuery('grant select on api.publication_status to authenticated');
    return { granted: true };
  },

  // M5-03: a throwaway account, because an email change moves the address, with a change requested.
  // Auth has mailed both addresses; the spec answers the mails. The account signs in with the
  // personas' fixture password (PW-02), so the spec can sign in at its new address; the session used
  // here is not printed.
  async 'arrange-email-change'() {
    const stamp = randomBytes(6).toString('hex');
    const [oldAddress, newAddress] = [`m503-old-${stamp}@test.local`, `m503-new-${stamp}@test.local`];
    const created = await adminAuth('/admin/users', { body: { email: oldAddress, email_confirm: true, password: PERSONA_PASSWORD } });
    if (created.status !== 200) throw new Error(`creating the account answered ${created.status}`);
    const session = await passwordSignIn(oldAddress, PERSONA_PASSWORD);
    if (session.status !== 200) throw new Error(`signing the account in answered ${session.status}`);
    const change = await auth('/user', { method: 'PUT', token: session.json.access_token, body: { email: newAddress } });
    if (change.status !== 200) throw new Error(`requesting the change answered ${change.status}`);
    return { id: created.json.id as string, oldAddress, newAddress };
  },

  async 'address-of'(userId) {
    const user = await adminAuth(`/admin/users/${userId}`, { method: 'GET' });
    if (user.status !== 200) throw new Error(`reading the account answered ${user.status}`);
    return { email: user.json.email as string };
  },

  // account.spec.ts: how many sessions Auth holds for an account, read from auth.sessions.
  async 'session-count'(userId) {
    const [row] = await ownerQuery<{ sessions: number }>('select count(*)::int as sessions from auth.sessions where user_id = $1', [userId]);
    return { sessions: row!.sessions };
  },

  // A platform admin's row would keep its account from being deleted (tenancy migration); none
  // but arrange-totp-admin's has one.
  async 'remove-user'(userId) {
    await ownerQuery('delete from cms.platform_admins where user_id = $1', [userId]);
    // A membership no longer goes with its user (20261212100000_membership_user_no_cascade).
    await ownerQuery('delete from cms.memberships where user_id = $1', [userId]);
    const removed = await adminAuth(`/admin/users/${userId}`, { method: 'DELETE' });
    if (removed.status !== 200) throw new Error(`removing the account answered ${removed.status}`);
    return { removed: true };
  },

  // PW-03: the token hash of a password-reset link for a fixed persona, as Auth builds it for
  // `{{ .TokenHash }}` in the reset mail. The confirm page refuses magic links, so auth.spec.ts's
  // link cases (M3-14 among them) use these. Following one signs the persona in on the set-password
  // page; the persona's password stays as it is unless one is set there, and the persona's other
  // sessions go on. Printed: a one-time token hash for a local test account, as the mailbox would show.
  async 'recovery-link'(persona) {
    if (persona === undefined || !Object.hasOwn(PERSONAS, persona)) throw new Error(`unknown persona: ${persona}`);
    const link = await adminAuth('/admin/generate_link', { body: { type: 'recovery', email: PERSONAS[persona as PersonaName].email } });
    if (link.status !== 200) throw new Error(`generating the link answered ${brief(link)}`);
    return { tokenHash: link.json.hashed_token as string };
  },

  // PW-03: a throwaway account invited by Auth itself, so the invitation mail (supabase/templates/
  // invite.html) arrives in Mailpit. It has no password and belongs to no tenant.
  async 'invite-account'() {
    const email = `pw03-invite-${randomBytes(6).toString('hex')}@test.local`;
    const invited = await adminAuth('/invite', { body: { email } });
    if (invited.status !== 200) throw new Error(`inviting the account answered ${brief(invited)}`);
    return { id: invited.json.id as string, email };
  },

  // PW-03: a throwaway account for a password reset, which signs in with the personas' fixture
  // password until it is reset. It belongs to no tenant.
  async 'arrange-account'() {
    const email = `pw03-reset-${randomBytes(6).toString('hex')}@test.local`;
    const created = await adminAuth('/admin/users', { body: { email, email_confirm: true, password: PERSONA_PASSWORD } });
    if (created.status !== 200) throw new Error(`creating the account answered ${brief(created)}`);
    return { id: created.json.id as string, email };
  },

  // Account names: a throwaway editor of demo, with no name yet, which the spec names on the account
  // page (the personas' stored sessions and names stay as they are). It signs in with the personas'
  // fixture password.
  async 'arrange-demo-account'(name) {
    const email = `name-${randomBytes(6).toString('hex')}@test.local`;
    const created = await adminAuth('/admin/users', { body: { email, email_confirm: true, password: PERSONA_PASSWORD, ...(name ? { user_metadata: { full_name: name } } : {}) } });
    if (created.status !== 200) throw new Error(`creating the account answered ${brief(created)}`);
    const id = created.json.id as string;
    await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [TENANT.demo, id]);
    return { id, email };
  },

  // Decision 95: earlier publications of a demo entry by a named editor, an account marked as
  // Litljómi's, an editor without a name and an account that doesn't exist, newest first, for
  // history-attribution.spec.ts. Returns the three accounts, which the spec removes.
  async 'arrange-publishers'(entryId) {
    const accounts = [
      { user_metadata: { full_name: 'Guðrún Aðalheiður Þorsteinsdóttir Briem Hafstein Thoroddsen' } },
      { user_metadata: { full_name: 'Starfsmaður' }, app_metadata: { litljomi_account: true } },
      {},
    ];
    const ids: string[] = [];
    for (const account of accounts) {
      const created = await adminAuth('/admin/users', { body: { email: `publisher-${randomBytes(6).toString('hex')}@test.local`, email_confirm: true, password: PERSONA_PASSWORD, ...account } });
      if (created.status !== 200) throw new Error(`creating the account answered ${brief(created)}`);
      ids.push(created.json.id as string);
      await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [TENANT.demo, ids.at(-1)]);
    }
    for (const [i, id] of [...ids, randomUUID()].entries()) {
      await ownerQuery(
        // Each with a title of its own, so no two fold into one row of the history (decision 111).
        `with revision as (
           insert into cms.revisions (tenant_id, entry_id, draft_version, schema_version, data, title, requested_by, committed_at)
           select tenant_id, entry_id, version, schema_version, data || jsonb_build_object('title', 'Eldri titill ' || $3::int), title, $2, now() - make_interval(days => $3, hours => $3) from cms.drafts where entry_id = $1 and tenant_id = $4
           returning id, tenant_id, entry_id, draft_version, requested_by, committed_at
         )
         insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id)
         select tenant_id, entry_id, 'publish', draft_version, requested_by, committed_at, 'committed', id from revision`,
        [entryId, id, i + 1, TENANT.demo],
      );
    }
    return { ids };
  },

  // An entry's latest publish, refused because its draft changed after „Birta“, as the worker records
  // it: the overview's longest message, for design.spec.ts. The overview lists a bounded number of what
  // waits, in no order of its own, so what earlier tests left refused and never published in the tenant is
  // archived first.
  async 'supersede-publish'(entryId) {
    const rows = await ownerQuery(
      `insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, status, error)
       select d.tenant_id, d.entry_id, 'publish', d.version, e.created_by, 'superseded', $2
       from cms.drafts d join cms.entries e on e.tenant_id = d.tenant_id and e.id = d.entry_id where d.entry_id = $1 returning id`,
      [entryId, { code: 'superseded' }],
    );
    if (rows.length !== 1) throw new Error('no such entry');
    await ownerQuery(
      `update cms.entries e set archived_at = now()
       where e.tenant_id = (select tenant_id from cms.entries where id = $1) and e.id <> $1 and e.archived_at is null and e.first_published_at is null
         and exists (select 1 from cms.publish_requests r where r.entry_id = e.id and r.status in ('failed_validation', 'superseded', 'rejected', 'failed'))`,
      [entryId],
    );
    return { superseded: true };
  },

  // Decision 94: demo's invitations go, with the log rows and the record the limit counts
  // (cms.invitation_sends, 20261221103000_invitation_sends.sql) and the accounts they made.
  async 'reset-invitations'() {
    const accounts = `(select id from auth.users where email like 'invited-%@test.local')`;
    await ownerQuery(`delete from cms.memberships where user_id in ${accounts}`);
    await ownerQuery('delete from cms.invitations where tenant_id = $1', [TENANT.demo]);
    await ownerQuery(`delete from cms.audit_log where tenant_id = $1 and action like '%invitation.%'`, [TENANT.demo]);
    await ownerQuery('delete from cms.invitation_sends where tenant_id = $1', [TENANT.demo]);
    await ownerQuery(`delete from cms.revoked_editors where tenant_id = $1 and (user_id in ${accounts} or email like 'invited-%@test.local')`, [TENANT.demo]);
    for (const { id } of await ownerQuery<{ id: string }>(`select id from auth.users where email like 'invited-%@test.local'`)) {
      const removed = await adminAuth(`/admin/users/${id}`, { method: 'DELETE' });
      if (removed.status !== 200) throw new Error(`removing the account answered ${removed.status}`);
    }
    return { reset: true };
  },

  async 'expire-invitation'(email) {
    const rows = await ownerQuery('update cms.invitations set expires_at = now() where tenant_id = $1 and email = $2 returning id', [TENANT.demo, email]);
    return { expired: rows.length };
  },

  // PW-03: a throwaway platform admin with a verified TOTP factor, for a reset (Auth then wants the
  // code before the password). It signs in with the personas' fixture password until it is reset;
  // the session that enrolled the factor is not printed. Printed: the factor's TOTP secret, a local
  // test account's, which the spec needs to give codes, as console.spec.ts reads it from the page.
  async 'arrange-totp-admin'() {
    const email = `pw03-admin-${randomBytes(6).toString('hex')}@test.local`;
    const created = await adminAuth('/admin/users', { body: { email, email_confirm: true, password: PERSONA_PASSWORD } });
    if (created.status !== 200) throw new Error(`creating the account answered ${brief(created)}`);
    const userId = created.json.id as string;
    await ownerQuery('insert into cms.platform_admins (user_id) values ($1)', [userId]);
    const session = await passwordSignIn(email, PERSONA_PASSWORD);
    if (session.status !== 200) throw new Error(`signing the account in answered ${brief(session)}`);
    const token = session.json.access_token as string;
    const factor = await auth('/factors', { token, body: { factor_type: 'totp', friendly_name: 'Console' } });
    if (factor.status !== 200) throw new Error(`enrolling the factor answered ${brief(factor)}`);
    const secret = factor.json.totp.secret as string;
    const challenge = await auth(`/factors/${factor.json.id}/challenge`, { token, body: {} });
    if (challenge.status !== 200) throw new Error(`challenging the factor answered ${brief(challenge)}`);
    const verified = await auth(`/factors/${factor.json.id}/verify`, { token, body: { challenge_id: challenge.json.id, code: totp(secret) } });
    if (verified.status !== 200) throw new Error(`verifying the factor answered ${brief(verified)}`);
    return { id: userId, email, secret };
  },
};

try {
  const step = steps[process.argv[2] ?? ''];
  if (!step) throw new Error(`unknown step: ${process.argv[2]}`);
  console.log(JSON.stringify(await step(process.argv[3])));
} catch (error) {
  console.error('console-admin failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await closeAll();
}
