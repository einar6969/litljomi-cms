// The platform_admin persona's steps for apps/cms/e2e/console.spec.ts, and a throwaway account's for
// sign-in-sessions.spec.ts, on the LOCAL stack only
// (env.ts refuses any host that is not loopback). They need the secret key, which the browser tests
// never hold, so the spec starts this file with `node`. Each step prints one line of JSON, never the
// secret key, a password or a session (recovery-link prints a one-time link token and
// arrange-totp-admin a throwaway account's TOTP secret, see there):
//   reset             removes the persona's MFA factors and sessions, so a rerun enrols from nothing;
//   factors           counts its verified and unverified factors.
import { randomBytes } from 'node:crypto';
import { adminAuth, auth, brief, passwordSignIn, totp } from '../src/auth-api.ts';
import { PERSONAS, PERSONA_PASSWORD, TENANT, type PersonaName } from '../src/fixtures.ts';
import { closeAll, ownerQuery } from '../src/sql.ts';
// Also: arrange-pages and clean-pages, the fixtures of console-pages.spec.ts (M4-05);
// arrange-email-change, address-of <id> and remove-user <id>, those of sign-in-sessions.spec.ts (M5-03);
// arrange-overview <state>, clean-overview, revoke-status-read and grant-status-read, those of the
// tenant overview's screenshots in design.spec.ts; recovery-link <persona>, the confirm page's link for
// auth.spec.ts (PW-03); invite-account, arrange-account and arrange-totp-admin, the accounts of
// password.spec.ts (PW-03); retire-singleton <type>, the first open of a singleton in design.spec.ts.

const { id } = PERSONAS.platform_admin;
/** The module tenant of the overview's fixture; nothing seeds it, so the slug is free. */
const OVERVIEW_TENANT = 'm4-probe';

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

  // The tenant overview's states (design.spec.ts) that no seeded tenant can hold on demand: its demo
  // tenant has changes and old failures from every run. A tenant of the m4-probe module, so the page
  // has a real structure; no seeded tenant changes. editor_demo is a member only while it exists.
  // `nothing-proven`: an active site and two drafts. `proven`: one of them published, every site
  // confirmed. `no-site`: the same with its site inactive. `withdrawn`: as `proven`, then unpublished
  // in a newer release, every site confirmed. Rerunnable: it clears first.
  async 'arrange-overview'(state) {
    if (state !== 'nothing-proven' && state !== 'proven' && state !== 'no-site' && state !== 'withdrawn') throw new Error(`unknown state: ${state}`);
    await steps['clean-overview']!();
    const editor = PERSONAS.editor_demo.id;
    const [tenant] = await ownerQuery<{ id: string }>(`insert into cms.tenants (slug, name) values ($1, 'M4 probe') returning id`, [OVERVIEW_TENANT]);
    const tenantId = tenant!.id;
    await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [tenantId, editor]);
    const [site] = await ownerQuery<{ id: string }>(
      `insert into cms.sites (tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
       values ($1, 'http://localhost:3299/overview', 'http://localhost:3299/overview/revalidate', gen_random_uuid(), $2) returning id`,
      [tenantId, state !== 'no-site'],
    );
    const entry = async (type: string, title: string, singleton: boolean): Promise<string> => {
      const [row] = await ownerQuery<{ id: string }>(
        `insert into cms.entries (tenant_id, type, slug, singleton, created_by) values ($1, $2, $3, $4, $5) returning id`,
        [tenantId, type, singleton ? null : `overview-${randomBytes(4).toString('hex')}`, singleton, editor],
      );
      await ownerQuery(
        `insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by) values ($1, $2, 1, $3, $4, $5)`,
        [row!.id, tenantId, { title }, title, editor],
      );
      return row!.id;
    };
    const event = await entry('event', 'Opnunarhátíð vorsins', false);
    await entry('event', 'Sumarhátíð', false);
    await entry('site-info', 'Upplýsingar', true);
    if (state === 'nothing-proven') return { arranged: state };
    const [revision] = await ownerQuery<{ id: string }>(
      `insert into cms.revisions (tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
       values ($1, $2, 1, 1, $3, 'Opnunarhátíð vorsins', $4) returning id`,
      [tenantId, event, { title: 'Opnunarhátíð vorsins' }, editor],
    );
    await ownerQuery(
      `update cms.entries set published_rev_id = $2, published_draft_version = 1, first_published_at = now(), last_published_at = now() where id = $1`,
      [event, revision!.id],
    );
    const [release] = await ownerQuery<{ id: string }>(
      `insert into cms.releases (tenant_id, number, status, delivered_at) values ($1, 1, 'delivered', now()) returning id`,
      [tenantId],
    );
    await ownerQuery(
      `insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, status, revision_id, release_id)
       values ($1, $2, 'publish', 1, $3, 'committed', $4, $5)`,
      [tenantId, event, editor, revision!.id, release!.id],
    );
    await ownerQuery(
      `insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, live_status, live_confirmed_at)
       values ($1, $2, $3, 'ok', 'ok', now())`,
      [release!.id, site!.id, tenantId],
    );
    if (state !== 'withdrawn') return { arranged: state };
    await ownerQuery(`update cms.entries set published_rev_id = null, published_draft_version = null where id = $1`, [event]);
    const [withdrawal] = await ownerQuery<{ id: string }>(
      `insert into cms.releases (tenant_id, number, status, delivered_at) values ($1, 2, 'delivered', now()) returning id`,
      [tenantId],
    );
    await ownerQuery(
      `insert into cms.publish_requests (tenant_id, entry_id, action, requested_by, status, release_id)
       values ($1, $2, 'unpublish', $3, 'committed', $4)`,
      [tenantId, event, editor, withdrawal!.id],
    );
    await ownerQuery(
      `insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, live_status, live_confirmed_at)
       values ($1, $2, $3, 'ok', 'ok', now())`,
      [withdrawal!.id, site!.id, tenantId],
    );
    return { arranged: state };
  },

  async 'clean-overview'() {
    const ids = `(select id from cms.tenants where slug = '${OVERVIEW_TENANT}')`;
    await ownerQuery(`update cms.entries set published_rev_id = null where tenant_id in ${ids}`);
    for (const table of ['site_deliveries', 'publish_requests', 'releases', 'revisions', 'drafts', 'entries', 'sites', 'memberships']) {
      await ownerQuery(`delete from cms.${table} where tenant_id in ${ids}`);
    }
    await ownerQuery(`delete from cms.audit_log where tenant_id in ${ids}`);
    await ownerQuery(`delete from cms.tenants where slug = '${OVERVIEW_TENANT}'`);
    return { cleaned: true };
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
