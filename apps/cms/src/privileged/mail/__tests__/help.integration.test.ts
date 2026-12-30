// A request for help from end to end on the local stack (SV-01; decision 113.3): the real module with an
// editor's real session, the secret key, the database's claim and limits, and both mails over the local
// SMTP, read back from Mailpit (nothing leaves the machine: Mailpit takes every address). The switch
// `help_request` gets a row for one tenant alone. The database's own rules are in 142_editor_mail.
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { deleteThrowawayUsers, newUser, passwordSession, sleep } from '../../../../../../tests/integration/src/auth-api.ts';
import { secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env, stack } from '../../../../../../tests/integration/src/env.ts';
import { closeAll, ownerQuery } from '../../../../../../tests/integration/src/sql.ts';
import { t } from '@/i18n/is';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { HelpDeps } from '../help';

// The integration files run in one process without isolation (vitest.integration.config.ts), so the
// request's client is replaced before the module is loaded, as the other files do.
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: async () => null }));
const { createAdminClient } = await import('../../admin-client');
const { requestHelp } = await import('../help');
const { sendDueMails } = await import('../due');

const token = randomBytes(4).toString('hex');
const A = { id: randomUUID(), slug: `help-a-${token}`, name: `Bakaríið ${token}` };
const B = { id: randomUUID(), slug: `help-b-${token}`, name: `Garðurinn ${token}` };
const HELP = t.app.helpEmail;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';

type Message = { ID: string; From: { Address: string }; To: { Address: string }[]; ReplyTo: { Address: string }[]; Subject: string; Text: string; HTML: string };
async function mails(match: (m: Message) => boolean): Promise<Message[]> {
  const list = (await (await fetch(`${env.mailUrl}/api/v1/messages?limit=500`)).json()) as { messages?: { ID: string }[] };
  const all = await Promise.all((list.messages ?? []).map(async (m) => (await (await fetch(`${env.mailUrl}/api/v1/message/${m.ID}`)).json()) as Message));
  return all.filter(match);
}
const to = (address: string) => (m: Message) => m.To.some((x) => x.Address.toLowerCase() === address.toLowerCase());
/** The requests that reached Litljómi from a tenant, and an editor's receipts. */
const requestsFrom = (tenant: { name: string }) => mails((m) => to(HELP)(m) && m.Subject === `Beiðni um aðstoð: ${tenant.name}`);
const receiptsOf = (email: string) => mails((m) => to(email)(m) && m.Subject === 'Beiðnin þín er komin til Litljóma');
async function wait<T>(read: () => Promise<T[]>, n: number): Promise<T[]> {
  for (let i = 0; i < 40; i++) {
    const found = await read();
    if (found.length >= n) return found;
    await sleep(250);
  }
  throw new Error(`fewer than ${n} mails`);
}

/** The module's dependencies for a visitor with this access token, as a request with their cookies has them. */
const depsFor = (accessToken: string): HelpDeps => {
  const client = createClient(env.apiUrl, env.publishableKey, { db: { schema: 'api' }, auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${accessToken}` } } }) as unknown as SupabaseClient;
  const getUser = client.auth.getUser.bind(client.auth);
  client.auth.getUser = () => getUser(accessToken);
  return { editor: client, admin: createAdminClient };
};
const account = async (prefix: string) => {
  const user = await newUser(prefix);
  return { ...user, deps: depsFor((await passwordSession(user)).json.access_token as string) };
};
const rows = (tenantId: string) => ownerQuery<{ kind: string; state: string; user_id: string }>('select kind, state, user_id from cms.editor_mails where tenant_id = $1 order by created_at, kind', [tenantId]);
const ask = (deps: HelpDeps, slug: string, text: string, over: Record<string, unknown> = {}) =>
  requestHelp(deps, slug, { text, path: `/t/${slug}`, width: 1440, height: 900, userAgent: UA, ...over });

let editorA: Awaited<ReturnType<typeof account>>;
let colleagueA: Awaited<ReturnType<typeof account>>;
let editorB: Awaited<ReturnType<typeof account>>;
let entryA: string;
let entryB: string;

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  vi.stubEnv('CMS_PUBLIC_URL', stack.cmsUrl);
  vi.stubEnv('CMS_ALERT_SMTP_HOST', '127.0.0.1');
  vi.stubEnv('CMS_ALERT_SMTP_PORT', String(stack.ports.smtp));
  vi.stubEnv('CMS_ALERT_EMAIL_FROM', 'status@test.local');
  vi.stubEnv('CMS_NOTIFY_EMAIL_FROM', 'notifications@test.local');
  vi.stubEnv('CMS_ALERT_EMAIL_TO', `ops-${token}@test.local`);
  for (const tenant of [A, B]) await ownerQuery('insert into cms.tenants (id, slug, name) values ($1, $2, $3)', [tenant.id, tenant.slug, tenant.name]);
  editorA = await account('help-editor-a');
  colleagueA = await account('help-colleague-a');
  editorB = await account('help-editor-b');
  await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2), ($1, $3), ($4, $5)', [A.id, editorA.id, colleagueA.id, B.id, editorB.id]);
  await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('help_request', $1)`, [A.id]);
  const create = async (deps: HelpDeps, tenantId: string) => {
    const { data, error } = await deps.editor.rpc('create_entry', { p_tenant_id: tenantId, p_type: 'news', p_slug: null });
    if (error) throw new Error(`create_entry: ${error.code}`);
    return data as string;
  };
  entryA = await create(editorA.deps, A.id);
  entryB = await create(editorB.deps, B.id);
});
afterAll(async () => {
  const ids = [A.id, B.id];
  await ownerQuery('delete from cms.feature_switches where tenant_id = any($1::uuid[])', [ids]);
  for (const table of ['editor_mails', 'drafts', 'entries', 'memberships', 'revoked_editors']) await ownerQuery(`delete from cms.${table} where tenant_id = any($1::uuid[])`, [ids]);
  await ownerQuery('delete from cms.tenants where id = any($1::uuid[])', [ids]);
  await deleteThrowawayUsers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeAll();
});

describe('a request for help', () => {
  it('reaches Litljómi as one mail to answer, with the page, the entry, the browser and the window, and the editor gets one receipt', async () => {
    const words = `Myndin birtist ekki ${randomUUID()}.\nHvað geri ég?`;
    expect(await ask(editorA.deps, A.slug, `  ${words}\r\n`, { path: `/t/${A.slug}/news/${entryA}` })).toEqual({ ok: true });

    const [request, ...more] = await wait(() => requestsFrom(A), 1);
    expect(more).toEqual([]);
    expect(request!.To.map((x) => x.Address)).toEqual([HELP]);
    expect(request!.ReplyTo.map((x) => x.Address)).toEqual([editorA.email]);
    expect(request!.From.Address).toBe('status@test.local');
    expect(request!.HTML).toBe('');
    const text = request!.Text.replace(/\r\n/g, '\n');
    expect(text).toContain(`${editorA.email} sendi þessa beiðni úr vefstjórn ${A.name}:\n\n${words}\n`);
    expect(text).toContain(`Vefur: ${A.name} (${A.slug})`);
    expect(text).toContain(`Síða: ${stack.cmsUrl}/t/${A.slug}/news/${entryA}`);
    expect(text).toContain(`Færsla: news, ${entryA}`);
    expect(text).toContain(`Vafri: ${UA}`);
    expect(text).toContain('Gluggi: 1440 × 900');

    const [receipt, ...others] = await wait(() => receiptsOf(editorA.email), 1);
    expect(others).toEqual([]);
    expect(receipt!.From.Address).toBe('notifications@test.local');
    expect(receipt!.ReplyTo ?? []).toEqual([]);
    expect(receipt!.Text).toContain(`Beiðnin sem þú sendir úr vefstjórn ${A.name} er komin til Litljóma.`);
    expect(receipt!.Text).not.toContain('Myndin');

    // The record: who, what kind, how it went. The words are in the mail alone.
    expect(await rows(A.id)).toEqual([
      { kind: 'help_request', state: 'sent', user_id: editorA.id },
      { kind: 'help_receipt', state: 'sent', user_id: editorA.id },
    ]);
    const stored = await ownerQuery<{ row: string }>('select to_jsonb(m)::text as row from cms.editor_mails m where m.tenant_id = $1', [A.id]);
    for (const { row } of stored) for (const part of ['Myndin', editorA.email, 'Mozilla', '/t/']) expect(row).not.toContain(part);
  });

  it("names no entry that is another tenant's, though the path says so", async () => {
    const words = `Önnur færsla ${randomUUID()}`;
    expect(await ask(colleagueA.deps, A.slug, words, { path: `/t/${A.slug}/news/${entryB}` })).toEqual({ ok: true });
    const [request] = (await wait(() => requestsFrom(A), 2)).filter((m) => m.Text.includes(words));
    expect(request!.ReplyTo.map((x) => x.Address)).toEqual([colleagueA.email]);
    expect(request!.Text).toContain(`Síða: ${stack.cmsUrl}/t/${A.slug}/news/${entryB}`);
    expect(request!.Text).not.toContain('Færsla:');
  });
});

describe('who gets nothing', () => {
  it("an editor of another tenant, asking in this one's name: refused before the secret key, and by the database too", async () => {
    const before = (await requestsFrom(A)).length;
    expect(await ask(editorB.deps, A.slug, 'Hleyptu mér inn')).toEqual({ ok: false, code: 'error' });
    const { data } = await secretClient().schema('api').rpc('editor_mail_claim_help', { p_tenant_id: A.id, p_actor: editorB.id });
    expect(data).toEqual({ result: 'not_found' });
    await sleep(500);
    expect((await requestsFrom(A)).length).toBe(before);
    expect(await receiptsOf(editorB.email)).toEqual([]);
  });

  it('a tenant whose switch is off: the form would not be there, and the database refuses', async () => {
    expect(await ask(editorB.deps, B.slug, 'Hjálp')).toEqual({ ok: false, code: 'off' });
    await sleep(500);
    expect(await requestsFrom(B)).toEqual([]);
    expect(await rows(B.id)).toEqual([]);
  });

  it('nobody, without a session', async () => {
    expect(await ask(depsFor('not-a-token'), A.slug, 'Hjálp')).toEqual({ ok: false, code: 'auth' });
  });
});

describe('the limits', () => {
  it("an editor's sixth request within the hour is refused and sends nothing, while a colleague still asks", async () => {
    const mine = async () => (await rows(A.id)).filter((r) => r.kind === 'help_request' && r.user_id === editorA.id).length;
    for (let n = await mine(); n < 5; n++) expect(await ask(editorA.deps, A.slug, `Beiðni ${n}`)).toEqual({ ok: true });
    const before = (await wait(() => requestsFrom(A), 6)).length;
    expect(await ask(editorA.deps, A.slug, 'Sú sjötta')).toEqual({ ok: false, code: 'rate_limited' });
    expect(await mine()).toBe(5);
    expect(await ask(colleagueA.deps, A.slug, 'Frá öðrum')).toEqual({ ok: true });
    expect((await wait(() => requestsFrom(A), before + 1)).length).toBe(before + 1);
    expect((await requestsFrom(A)).some((m) => m.Text.includes('Sú sjötta'))).toBe(false);
  });

  it("the tenant's twenty-first in a day is refused, whoever asks", async () => {
    // Nineteen more of the tenant's own, an hour old so that no account's hour is in the way.
    const have = (await rows(A.id)).filter((r) => r.kind === 'help_request').length;
    await ownerQuery(
      `insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, state, attempted_at, created_at)
       select $1, $2, 'help_request', gen_random_uuid(), 'sent', now(), now() - interval '2 hours' from generate_series(1, $3)`,
      [A.id, randomUUID(), 20 - have],
    );
    expect(await ask(colleagueA.deps, A.slug, 'Sú tuttugasta og fyrsta')).toEqual({ ok: false, code: 'rate_limited' });
  });

  // The claims alone, all sent before any is answered: no mail is needed to count them.
  const claimAtOnce = (user: string, tenants: readonly string[]) =>
    Promise.all(tenants.map(async (tenantId) => ((await secretClient().schema('api').rpc('editor_mail_claim_help', { p_tenant_id: tenantId, p_actor: user })).data as { result: string }).result));

  it('ten requests at once from one editor: five are claimed, and no more', async () => {
    await ownerQuery('delete from cms.editor_mails where tenant_id = $1', [A.id]);
    const results = await claimAtOnce(editorA.id, Array<string>(10).fill(A.id));
    expect(results.sort()).toEqual([...Array<string>(5).fill('claimed'), ...Array<string>(5).fill('rate_limited')]);
  });

  // The slack the migration's header names: each tenant counts its own one after the other, and does not
  // see the one request that is being claimed in the other at that instant.
  it('at once in two tenants, one editor passes the five by one at most', async () => {
    await ownerQuery('delete from cms.editor_mails where tenant_id = any($1::uuid[])', [[A.id, B.id]]);
    await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('help_request', $1)`, [B.id]);
    await ownerQuery('insert into cms.memberships (tenant_id, user_id) values ($1, $2)', [B.id, editorA.id]);
    const results = await claimAtOnce(editorA.id, Array.from({ length: 16 }, (_, i) => (i % 2 === 0 ? A.id : B.id)));
    const claimed = results.filter((result) => result === 'claimed').length;
    expect(claimed).toBeGreaterThanOrEqual(5);
    expect(claimed).toBeLessThanOrEqual(6);
    expect(results.filter((result) => result === 'rate_limited')).toHaveLength(16 - claimed);
    // And once they are in, neither tenant gives out another.
    expect(await claimAtOnce(editorA.id, [A.id, B.id])).toEqual(['rate_limited', 'rate_limited']);
  });
});

describe('when the mail server is away', () => {
  it('the form is told, nothing arrives, and a later receipt is sent by the sweep', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Both: the editor's hour counts every tenant, and the test above leaves up to five claims in the second.
    await ownerQuery('delete from cms.editor_mails where tenant_id = any($1::uuid[])', [[A.id, B.id]]);
    const { alertEmailConfig } = await import('../../worker/alert-email');
    const dead = () => ({ ...alertEmailConfig()!, port: 9 });
    const words = `Kemst þetta ${randomUUID()}`;
    expect(await ask({ ...editorA.deps, config: dead }, A.slug, words)).toEqual({ ok: false, code: 'send_failed' });
    expect(await rows(A.id)).toEqual([{ kind: 'help_request', state: 'failed', user_id: editorA.id }]);
    expect((await requestsFrom(A)).some((m) => m.Text.includes(words))).toBe(false);

    // The request goes out, the receipt does not: the editor's answer is still yes, and the sweep sends it.
    let sent = 0;
    const { sendSmtp } = await import('../../worker/alert-email');
    const receiptFails: HelpDeps['send'] = async (config, mail) => {
      if (++sent === 2) throw Object.assign(new Error('down'), { code: 'ECONNECTION' });
      await sendSmtp(config, mail);
    };
    const receipts = (await receiptsOf(editorA.email)).length;
    expect(await ask({ ...editorA.deps, send: receiptFails }, A.slug, `${words} aftur`)).toEqual({ ok: true });
    expect((await rows(A.id)).slice(1)).toEqual([
      { kind: 'help_request', state: 'sent', user_id: editorA.id },
      { kind: 'help_receipt', state: 'failed', user_id: editorA.id },
    ]);
    const db = createAdminClient();
    await sendDueMails(db, { now: () => Date.now() + 9 * 60_000 });
    expect((await receiptsOf(editorA.email)).length).toBe(receipts);
    await sendDueMails(db, { now: () => Date.now() + 11 * 60_000 });
    expect((await wait(() => receiptsOf(editorA.email), receipts + 1)).length).toBe(receipts + 1);
    expect((await rows(A.id)).at(-1)).toEqual({ kind: 'help_receipt', state: 'sent', user_id: editorA.id });
  });
});
