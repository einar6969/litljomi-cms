// Self-service invitations from end to end on the local stack (decision 94): the real module with the
// editors' real sessions, the secret key, Auth's own invitation mail and the CMS's mails over the
// local SMTP, read back from Mailpit. The refusals and races are the database's, in
// supabase/tests/database/126 and tests/integration/src/editor-invitations.test.ts.
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { adminAuth, auth, brief, deleteThrowawayUsers, mailsTo, newUser, passwordSession, sleep, tokenHashOf, waitMail } from '../../../../../../tests/integration/src/auth-api.ts';
import { env, stack } from '../../../../../../tests/integration/src/env.ts';
import { closeAll, ownerQuery } from '../../../../../../tests/integration/src/sql.ts';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { EditorDeps } from '../editors';

// The integration files run in one process without isolation (vitest.integration.config.ts), so the
// request's client is replaced before the module is loaded, as the other files do: loading the real one
// here would leave `next/headers` unmocked for the files after this one.
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: async () => null }));
const { createAdminClient } = await import('../../admin-client');
const { acceptInvitation, cancelInvitation, historyPublishers, inviteEditor, listEditors, notifyAccepted, pendingInvitations } = await import('../editors');
const { mailIsConfigured, sendMail } = await import('../mail');

const token = randomBytes(4).toString('hex');
const A = { id: randomUUID(), slug: `inv-a-${token}`, name: 'Bakaríið' };
const B = { id: randomUUID(), slug: `inv-b-${token}`, name: 'Garðurinn' };
const admins = `admin-${token}@test.local`;
const created: string[] = [];

/** The module's dependencies for a visitor with this access token, as a request with their cookies has them. */
const depsFor = (accessToken: string): EditorDeps => {
  const client = createClient(env.apiUrl, env.publishableKey, { db: { schema: 'api' }, auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${accessToken}` } } }) as unknown as SupabaseClient;
  const getUser = client.auth.getUser.bind(client.auth);
  client.auth.getUser = () => getUser(accessToken);
  return { editor: client, admin: createAdminClient, send: sendMail, canSend: mailIsConfigured };
};
const account = async (prefix: string) => {
  const user = await newUser(prefix);
  return { ...user, deps: depsFor((await passwordSession(user)).json.access_token as string) };
};
const tenantsOf = async (userId: string) => (await ownerQuery<{ tenant_id: string }>('select tenant_id from cms.memberships where user_id = $1', [userId])).map((r) => r.tenant_id);
const userIdOf = async (email: string) => (await ownerQuery<{ id: string }>('select id from auth.users where email = $1', [email]))[0]?.id;

let editorA: Awaited<ReturnType<typeof account>>;
let editorB: Awaited<ReturnType<typeof account>>;

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  vi.stubEnv('CMS_PUBLIC_URL', stack.cmsUrl);
  vi.stubEnv('CMS_ALERT_SMTP_HOST', '127.0.0.1');
  vi.stubEnv('CMS_ALERT_SMTP_PORT', String(stack.ports.smtp));
  vi.stubEnv('CMS_ALERT_EMAIL_FROM', 'cms@test.local');
  vi.stubEnv('CMS_ALERT_EMAIL_TO', admins);
  for (const t of [A, B]) await ownerQuery('insert into cms.tenants (id, slug, name) values ($1, $2, $3)', [t.id, t.slug, t.name]);
  editorA = await account('inv-editor-a');
  editorB = await account('inv-editor-b');
  await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2), ($3, $4)', [A.id, editorA.id, B.id, editorB.id]);
});
afterAll(async () => {
  const ids = [A.id, B.id];
  for (const table of ['publish_requests', 'revisions', 'entries', 'memberships', 'revoked_editors', 'invitations', 'invitation_sends']) await ownerQuery(`delete from cms.${table} where tenant_id = any($1::uuid[])`, [ids]);
  await ownerQuery('delete from cms.tenants where id = any($1::uuid[])', [ids]);
  await deleteThrowawayUsers();
  await deleteThrowawayUsers(created);
  vi.unstubAllEnvs();
  await closeAll();
});

describe('a new account', () => {
  const email = `inv-new-${token}@test.local`;

  it("is invited by Auth's mail, gets no access from its link, accepts, and the platform admin hears of it once", async () => {
    expect(await inviteEditor(editorA.deps, A.slug, email)).toEqual({ ok: true, result: 'sent' });
    const [mail] = await waitMail(email);
    expect(await listEditors(editorA.deps, A.slug)).toMatchObject({ editors: [{ email: editorA.email }], invitations: [{ email, state: 'sent' }] });

    const session = await auth('/verify', { body: { type: 'invite', token_hash: tokenHashOf(mail!) } });
    expect(session.status, brief(session)).toBe(200);
    const id = (await userIdOf(email))!;
    created.push(id);
    expect(await tenantsOf(id)).toEqual([]);
    const named = await auth('/user', { method: 'PUT', token: session.json.access_token, body: { password: randomBytes(12).toString('hex'), data: { full_name: 'Nýja Nafnið' } } });
    expect(named.status, brief(named)).toBe(200);

    const deps = depsFor(session.json.access_token);
    const [waiting, ...others] = await pendingInvitations(deps);
    expect([waiting?.tenantName, others]).toEqual([A.name, []]);
    const answer = await acceptInvitation(deps, waiting!.id);
    expect(answer).toMatchObject({ result: 'accepted', slug: A.slug });
    if (answer.result !== 'accepted') throw new Error('not accepted');
    await notifyAccepted(deps, answer.acceptance);
    expect(await tenantsOf(id)).toEqual([A.id]);
    expect(await acceptInvitation(deps, waiting!.id)).toEqual({ result: 'not_found' });

    await waitMail(admins);
    await sleep(500);
    const notices = await mailsTo(admins);
    expect(notices).toHaveLength(1);
    expect(notices[0]!.Subject).toBe(`[Litljómi CMS] New editor: ${A.name}`);
    expect(notices[0]!.Text).toContain(`Editor: Nýja Nafnið <${email}>`);
    expect(notices[0]!.Text).toContain(`Invited by: ${editorA.email}`);
    // Its editors now see each other, by name; another tenant's editor sees neither.
    const list = await listEditors(editorA.deps, A.slug);
    expect(list).toMatchObject({ ok: true, invitations: [] });
    expect(list.ok && list.editors.map((e) => [e.email, e.name])).toEqual([[editorA.email, null], [email, 'Nýja Nafnið']]);
    expect(await listEditors(editorB.deps, A.slug)).toEqual({ ok: false, code: 'error' });
  });
});

describe('an existing account', () => {
  it('invited by two tenants gets a mail from each with no token, and joins only the one it accepts', async () => {
    const person = await account('inv-existing');
    expect(await inviteEditor(editorA.deps, A.slug, person.email)).toEqual({ ok: true, result: 'sent' });
    expect(await inviteEditor(editorB.deps, B.slug, person.email)).toEqual({ ok: true, result: 'sent' });
    const mails = await waitMail(person.email, 2);
    expect(mails.map((m) => m.Text.match(/ritstjóri vefsins (.+?)\. /)?.[1]).sort()).toEqual([A.name, B.name]);
    for (const mail of mails) {
      expect(mail.HTML).toContain(`href="${stack.cmsUrl}/login?next=/invitation"`);
      expect(mail.HTML + mail.Text).not.toMatch(/token/i);
    }
    const waiting = await pendingInvitations(person.deps);
    expect(waiting.map((w) => w.tenantName)).toEqual([A.name, B.name]);
    // Another account can't take it, though it knows the id.
    expect(await acceptInvitation(editorA.deps, waiting[1]!.id)).toEqual({ result: 'not_found' });
    expect(await acceptInvitation(person.deps, waiting[1]!.id)).toMatchObject({ result: 'accepted', slug: B.slug });
    expect(await tenantsOf(person.id)).toEqual([B.id]);
    expect((await pendingInvitations(person.deps)).map((w) => w.tenantName)).toEqual([A.name]);
  });

  it('cancelled before it is accepted: nothing waits; a cancellation of another tenant is refused', async () => {
    const person = await account('inv-cancelled');
    await inviteEditor(editorA.deps, A.slug, person.email);
    const [waiting] = await pendingInvitations(person.deps);
    expect(await cancelInvitation(editorB.deps, B.slug, waiting!.id)).toEqual({ ok: false, code: 'error' });
    expect(await cancelInvitation(editorA.deps, A.slug, waiting!.id)).toEqual({ ok: true, result: 'cancelled' });
    expect(await pendingInvitations(person.deps)).toEqual([]);
    expect(await acceptInvitation(person.deps, waiting!.id)).toEqual({ result: 'not_found' });
  });
});

describe('a revoked editor', () => {
  it('is refused at the address they had and at the one they have now', async () => {
    const person = await account('inv-revoked');
    await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [A.id, person.id]);
    const { error } = await createAdminClient().rpc('admin_revoke_editor', { p_tenant_id: A.id, p_user_id: person.id, p_email: person.email });
    expect(error).toBeNull();
    const renamed = `now-${person.email}`;
    const changed = await adminAuth(`/admin/users/${person.id}`, { method: 'PUT', body: { email: renamed, email_confirm: true } });
    expect(changed.status, brief(changed)).toBe(200);
    expect(await inviteEditor(editorA.deps, A.slug, person.email)).toEqual({ ok: true, result: 'revoked' });
    expect(await inviteEditor(editorA.deps, A.slug, renamed)).toEqual({ ok: true, result: 'revoked' });
    expect(await mailsTo(person.email)).toEqual([]);
    expect(await mailsTo(renamed)).toEqual([]);
  });
});

describe("an account marked as Litljómi's", () => {
  it('is left out of the list, and edits and invites as before', async () => {
    const own = await account('inv-own');
    await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [B.id, own.id]);
    const marked = await adminAuth(`/admin/users/${own.id}`, { method: 'PUT', body: { app_metadata: { litljomi_account: true } } });
    expect(marked.status, brief(marked)).toBe(200);
    const list = await listEditors(editorB.deps, B.slug);
    expect(list.ok && list.editors.map((e) => e.email)).not.toContain(own.email);
    expect(await inviteEditor(own.deps, B.slug, `inv-by-own-${token}@test.local`)).toEqual({ ok: true, result: 'sent' });
    created.push((await userIdOf(`inv-by-own-${token}@test.local`))!);
  });
});

describe("an entry's publishers (decision 95)", () => {
  /** An entry of the tenant with one committed publication by each account. */
  const entryBy = async (tenantId: string, publishers: string[]) => {
    const [entry] = await ownerQuery<{ id: string }>(`insert into cms.entries (tenant_id, type, created_by) values ($1, 'news', $2) returning id`, [tenantId, publishers[0]]);
    for (const [i, id] of publishers.entries()) {
      const [revision] = await ownerQuery<{ id: string }>(
        `insert into cms.revisions (tenant_id, entry_id, draft_version, schema_version, data, requested_by) values ($1, $2, $3, 1, '{}', $4) returning id`,
        [tenantId, entry!.id, i + 1, id],
      );
      await ownerQuery(
        `insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id) values ($1, $2, 'publish', $3::int, $4, now() + $3::int * interval '1 second', 'committed', $5)`,
        [tenantId, entry!.id, i + 1, id, revision!.id],
      );
    }
    return entry!.id;
  };
  const join = (tenantId: string, userId: string) => ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [tenantId, userId]);
  const metadata = async (id: string, body: object) => expect((await adminAuth(`/admin/users/${id}`, { method: 'PUT', body })).status).toBe(200);

  it('are named to the editors of its tenant alone, and only those who published it and edit it still', async () => {
    const [named, own, bystander, former] = [await account('pub-named'), await account('pub-own'), await account('pub-bystander'), await account('pub-former')];
    for (const person of [named, own, bystander, former]) await join(A.id, person.id);
    await metadata(named.id, { user_metadata: { full_name: 'Jóna Jónsdóttir' } });
    await metadata(own.id, { user_metadata: { full_name: 'Starfsmaður' }, app_metadata: { litljomi_account: true } });
    await metadata(bystander.id, { app_metadata: { litljomi_account: true } });
    await metadata(former.id, { user_metadata: { full_name: 'Fyrrverandi' } });
    const entry = await entryBy(A.id, [named.id, own.id, former.id, randomUUID(), editorA.id]);
    await ownerQuery('delete from cms.memberships where tenant_id = $1 and user_id = $2', [A.id, former.id]);

    const answer = await historyPublishers(editorA.deps, A.slug, entry);
    if (!answer.ok) throw new Error(answer.code);
    expect(answer.publishers).toHaveLength(2);
    expect(answer.publishers).toEqual(expect.arrayContaining([{ id: named.id, name: 'Jóna Jónsdóttir', litljomi: false }, { id: own.id, name: null, litljomi: true }]));

    // Another tenant's editor gets nothing: not through that tenant, and not by naming its entry in their own.
    expect(await historyPublishers(editorB.deps, A.slug, entry)).toEqual({ ok: false, code: 'error' });
    expect(await historyPublishers(editorB.deps, B.slug, entry)).toEqual({ ok: true, publishers: [], savedBy: null, draftVersion: null });
    // An editor of both, asking through the wrong one, gets nothing either; nor does one whose access has ended.
    await join(B.id, named.id);
    expect(await historyPublishers(named.deps, B.slug, entry)).toEqual({ ok: true, publishers: [], savedBy: null, draftVersion: null });
    expect(await historyPublishers(former.deps, A.slug, entry)).toEqual({ ok: false, code: 'error' });
  });
});
