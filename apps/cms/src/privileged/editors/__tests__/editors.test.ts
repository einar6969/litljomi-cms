// Who edits a tenant: the order of the checks, what reaches the secret key, what is said to an inviter
// and what is never logged (privileged/editors; architecture §4.4). The rules of the database are in
// supabase/tests/database/126, and the whole path against the local stack in editors.integration.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { acceptInvitation, cancelInvitation, historyPublishers, inviteEditor, listEditors, notifyAccepted, pendingInvitations, tenantPeople } = await import('../editors');

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TENANT = { id: uuid(1), slug: 'acme', name: 'Acme', status: 'active' };
const ME = { id: uuid(2), email: 'Me@example.is', email_confirmed_at: 'x', user_metadata: { full_name: 'Ég Sjálf' }, app_metadata: {} };
const HIDDEN = { id: uuid(3), email: 'agent@example.is', user_metadata: {}, app_metadata: { litljomi_account: true } };
const GONE = uuid(4);
const ENDED = { id: uuid(5), email: 'ended-now@example.is', user_metadata: {}, app_metadata: {} };
const INVITATION = uuid(6);
const ENTRY = uuid(7);
const NAMED = { id: uuid(8), email: 'named@example.is', user_metadata: { full_name: 'Jóna  Jónsdóttir' }, app_metadata: {} };
const NAMELESS = { id: uuid(9), email: 'nameless@example.is', user_metadata: {}, app_metadata: {} };

type Answer = { data?: unknown; error?: unknown };
function setup(over: { publishers?: string[]; revisionsError?: unknown; accounts?: { id: string }[]; user?: unknown; tenant?: unknown; rpc?: Record<string, unknown>; invite?: Answer; send?: () => Promise<void>; canSend?: boolean } = {}) {
  const users = new Map<string, unknown>([ME, HIDDEN, ENDED, NAMED, NAMELESS, ...(over.accounts ?? [])].map((u) => [u.id, u]));
  const rpc = vi.fn(async (fn: string, _args: unknown) => {
    const answers: Record<string, unknown> = {
      invitation_list: { members: [ME.id, HIDDEN.id, GONE], invitations: [{ id: INVITATION, email: 'new@example.is', requested_at: '2026-12-15T10:00:00Z', delivery: 'sent', expired: false }], revoked: [ENDED.id, GONE] },
      invitation_create: { result: 'created', id: INVITATION, attempt: 2 },
      invitation_delivery: null,
      ...over.rpc,
    };
    const answer = answers[fn];
    return answer instanceof Error ? { data: null, error: { code: answer.message } } : { data: answer, error: null };
  });
  const invite = vi.fn(async (_email: string) => ({ data: {}, error: null, ...over.invite }));
  const getUserById = vi.fn(async (id: string) => (users.has(id) ? { data: { user: users.get(id) }, error: null } : { data: { user: null }, error: { status: 404, code: 'user_not_found' } }));
  const admin = vi.fn(() => ({ rpc, auth: { admin: { inviteUserByEmail: invite, getUserById } } }) as never);
  const filters: [string, unknown][] = [];
  const maybeSingle = vi.fn(async () => ({ data: 'tenant' in over ? over.tenant : TENANT, error: null }));
  const editor = {
    auth: { getUser: vi.fn(async () => ({ data: { user: 'user' in over ? over.user : ME }, error: null })) },
    from: vi.fn((table: string) => {
      if (table !== 'revision_list') return { select: () => ({ eq: () => ({ maybeSingle }) }) };
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => (filters.push([column, value]), chain),
        order: (column: string, o: { ascending: boolean }) => (filters.push([column, o.ascending ? 'asc' : 'desc']), chain),
        limit: async (n: number) => (filters.push(['limit', n]), { data: (over.publishers ?? []).map((id) => ({ requested_by: id })), error: over.revisionsError ?? null }),
      };
      return chain;
    }),
  } as never;
  const send = vi.fn(over.send ?? (async () => undefined));
  return { deps: { editor, admin, send, canSend: () => over.canSend ?? true }, rpc, invite, admin, send, getUserById, filters };
}

const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
beforeEach(() => {
  errors.mockClear();
  vi.stubEnv('CMS_PUBLIC_URL', 'https://cms.example.is');
});

describe('the secret key is not reached before the checks pass', () => {
  it.each([
    ['no session', { user: null }, 'auth'],
    ['an address Auth has not confirmed', { user: { ...ME, email_confirmed_at: undefined } }, 'auth'],
    ['a tenant the visitor does not edit', { tenant: null }, 'error'],
    ['a suspended tenant', { tenant: { ...TENANT, status: 'suspended' } }, 'error'],
  ])('%s', async (_name, over, code) => {
    const { deps, admin, send } = setup(over);
    expect(await listEditors(deps, 'acme')).toEqual({ ok: false, code });
    expect(await inviteEditor(deps, 'acme', 'new@example.is')).toEqual({ ok: false, code });
    expect(await cancelInvitation(deps, 'acme', INVITATION)).toEqual({ ok: false, code });
    expect(await historyPublishers(deps, 'acme', ENTRY)).toEqual({ ok: false, code });
    expect(await tenantPeople(deps, 'acme')).toEqual({ ok: false, code });
    expect(admin).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('an invited person without a confirmed address', async () => {
    const { deps, admin } = setup({ user: { ...ME, email_confirmed_at: null } });
    expect(await pendingInvitations(deps)).toEqual([]);
    expect(await acceptInvitation(deps, INVITATION)).toEqual({ result: 'auth' });
    expect(admin).not.toHaveBeenCalled();
  });
});

describe('listEditors', () => {
  it("names the tenant's editors, without Litljómi's marked accounts and deleted ones, and nothing about who was revoked", async () => {
    const { deps, rpc } = setup();
    expect(await listEditors(deps, 'acme')).toEqual({
      ok: true,
      editors: [{ id: ME.id, email: 'me@example.is', name: 'Ég Sjálf' }],
      invitations: [{ id: INVITATION, email: 'new@example.is', requestedAt: '2026-12-15T10:00:00Z', state: 'sent' }],
    });
    expect(rpc).toHaveBeenCalledWith('invitation_list', { p_tenant_id: TENANT.id, p_actor: ME.id });
  });

  it('an account that writes the mark on itself, in the metadata it can write, is still shown', async () => {
    const self = { ...ME, user_metadata: { ...ME.user_metadata, litljomi_account: true } };
    const { deps } = setup({ rpc: { invitation_list: { members: [self.id], invitations: [], revoked: [] } }, accounts: [self] });
    expect(await listEditors(deps, 'acme')).toMatchObject({ editors: [{ id: ME.id }] });
  });

  it('is refused when the database says the actor is no member', async () => {
    expect(await listEditors(setup({ rpc: { invitation_list: null } }).deps, 'acme')).toEqual({ ok: false, code: 'error' });
  });
});

describe('historyPublishers', () => {
  const members = { members: [ME.id, HIDDEN.id, NAMED.id, NAMELESS.id, GONE], invitations: [], revoked: [ENDED.id] };

  it("names the entry's publishers who edit the tenant now, without addresses, and not the reader, former editors or deleted accounts", async () => {
    const { deps, filters, getUserById } = setup({ publishers: [NAMED.id, ME.id, NAMED.id, HIDDEN.id, NAMELESS.id, ENDED.id, GONE], rpc: { invitation_list: members } });
    const answer = await historyPublishers(deps, 'acme', ENTRY);
    expect(answer).toEqual({
      ok: true,
      publishers: [
        { id: HIDDEN.id, name: null, litljomi: true },
        { id: NAMED.id, name: 'Jóna Jónsdóttir', litljomi: false },
        { id: NAMELESS.id, name: null, litljomi: false },
      ],
    });
    expect(JSON.stringify(answer)).not.toContain('@');
    // The entry's own revisions in the tenant, as the panel lists them; Auth is asked once for each.
    expect(filters).toEqual([['entry_id', ENTRY], ['tenant_id', TENANT.id], ['committed_at', 'desc'], ['id', 'desc'], ['limit', 50]]);
    expect(getUserById.mock.calls.map(([id]) => id)).toEqual([HIDDEN.id, NAMED.id, NAMELESS.id, GONE]);
  });

  it("says nothing of a member who did not publish the entry, Litljómi's accounts above all, and doesn't look them up", async () => {
    const { deps, getUserById } = setup({ publishers: [NAMED.id], rpc: { invitation_list: members } });
    expect(await historyPublishers(deps, 'acme', ENTRY)).toEqual({ ok: true, publishers: [{ id: NAMED.id, name: 'Jóna Jónsdóttir', litljomi: false }] });
    expect(getUserById).toHaveBeenCalledExactlyOnceWith(NAMED.id);
  });

  it("gives no name for an account of Litljómi's, and takes no mark an account writes on itself", async () => {
    const own = { ...HIDDEN, user_metadata: { full_name: 'Starfsmaður' } };
    const self = { ...NAMED, user_metadata: { ...NAMED.user_metadata, litljomi_account: true } };
    const { deps } = setup({ publishers: [own.id, self.id], accounts: [own, self], rpc: { invitation_list: members } });
    expect(await historyPublishers(deps, 'acme', ENTRY)).toEqual({ ok: true, publishers: [{ id: own.id, name: null, litljomi: true }, { id: self.id, name: 'Jóna Jónsdóttir', litljomi: false }] });
  });

  it.each([
    ['an entry with no revisions the editor can see', []],
    ['one the reader alone published', [ME.id, ME.id]],
  ])('%s: the secret key is not reached', async (_name, publishers) => {
    const { deps, admin } = setup({ publishers });
    expect(await historyPublishers(deps, 'acme', ENTRY)).toEqual({ ok: true, publishers: [] });
    expect(admin).not.toHaveBeenCalled();
  });

  it('is refused when the database says the reader is no member, and throws a read that fails with its code alone', async () => {
    const refused = setup({ publishers: [NAMED.id], rpc: { invitation_list: null } });
    expect(await historyPublishers(refused.deps, 'acme', ENTRY)).toEqual({ ok: false, code: 'error' });
    expect(refused.getUserById).not.toHaveBeenCalled();
    const { deps, admin } = setup({ revisionsError: { code: '57014', message: 'boom' } });
    await expect(historyPublishers(deps, 'acme', ENTRY)).rejects.toThrow(/^revision_list: 57014$/);
    expect(admin).not.toHaveBeenCalled();
  });
});

describe('inviteEditor', () => {
  it('records the invitation, then sends it, then records that it was sent, for that attempt', async () => {
    const { deps, rpc, invite, send } = setup();
    expect(await inviteEditor(deps, 'acme', 'new@example.is')).toEqual({ ok: true, result: 'sent' });
    expect(rpc.mock.calls.slice(1)).toEqual([
      ['invitation_create', { p_tenant_id: TENANT.id, p_email: 'new@example.is', p_actor: ME.id }],
      ['invitation_delivery', { p_invitation_id: INVITATION, p_attempt: 2, p_sent: true }],
    ]);
    expect(invite).toHaveBeenCalledExactlyOnceWith('new@example.is');
    expect(rpc.mock.invocationCallOrder[1]).toBeLessThan(invite.mock.invocationCallOrder[0]!);
    expect(send).not.toHaveBeenCalled();
  });

  it('an address with an account gets the CMS mail, with no token, and the inviter the same answer', async () => {
    const { deps, send } = setup({ invite: { error: { status: 422, code: 'email_exists' } } });
    expect(await inviteEditor(deps, 'acme', 'new@example.is')).toEqual({ ok: true, result: 'sent' });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: 'new@example.is', text: expect.stringContaining('https://cms.example.is/login?next=/invitation') }));
  });

  it.each([
    ["an editor's address", 'me@example.is', 'already_editor'],
    ["one of Litljómi's marked accounts", 'agent@example.is', 'already_editor'],
    ['the present address of an account whose editing was ended', 'ended-now@example.is', 'revoked'],
  ])('%s: nothing is recorded or sent', async (_name, email, result) => {
    const { deps, rpc, invite, send } = setup();
    expect(await inviteEditor(deps, 'acme', email)).toEqual({ ok: true, result });
    expect(rpc.mock.calls.map(([fn]) => fn)).toEqual(['invitation_list']);
    expect(invite).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("without the CMS's own SMTP nobody is invited, whether or not the address has an account", async () => {
    const { deps, admin } = setup({ canSend: false });
    expect(await inviteEditor(deps, 'acme', 'new@example.is')).toEqual({ ok: false, code: 'error' });
    expect(admin).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalled();
  });

  it.each(['revoked', 'rate_limited'])('the database answers %s: nothing is sent', async (result) => {
    const { deps, invite } = setup({ rpc: { invitation_create: { result } } });
    expect(await inviteEditor(deps, 'acme', 'new@example.is')).toEqual({ ok: true, result });
    expect(invite).not.toHaveBeenCalled();
  });

  it.each([
    ["Auth's mail limit", { invite: { error: { status: 429, code: 'over_email_send_rate_limit' } } }],
    ['the CMS mail server', { invite: { error: { status: 422, code: 'email_exists' } }, send: () => Promise.reject(Object.assign(new Error('550 <new@example.is> refused'), { code: 'EENVELOPE' })) }],
  ])('a failure of %s is recorded, said, and logged without the address', async (_name, over) => {
    const { deps, rpc } = setup(over);
    expect(await inviteEditor(deps, 'acme', 'new@example.is')).toEqual({ ok: true, result: 'send_failed' });
    expect(rpc).toHaveBeenLastCalledWith('invitation_delivery', { p_invitation_id: INVITATION, p_attempt: 2, p_sent: false });
    expect(errors).toHaveBeenCalled();
    expect(JSON.stringify(errors.mock.calls)).not.toContain('new@example.is');
  });
});

describe('acceptInvitation and its notice', () => {
  const row = { result: 'accepted', tenant_id: TENANT.id, tenant_slug: 'acme', tenant_name: 'Acme', invited_by: ENDED.id, accepted_at: '2026-12-15T10:05:00Z' };

  it('passes the account and address Auth verified, and gives what the notice needs', async () => {
    const { deps, rpc, send } = setup({ rpc: { invitation_accept: row } });
    const answer = await acceptInvitation(deps, INVITATION);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('invitation_accept', { p_invitation_id: INVITATION, p_user_id: ME.id, p_email: 'me@example.is' });
    expect(answer).toEqual({ result: 'accepted', slug: 'acme', acceptance: { tenantName: 'Acme', invitedBy: ENDED.id, acceptedAt: row.accepted_at, editor: { id: ME.id, email: 'me@example.is', name: 'Ég Sjálf' } } });
    if (answer.result !== 'accepted') throw new Error('not accepted');
    await notifyAccepted(deps, answer.acceptance);
    expect(send).toHaveBeenCalledTimes(1);
    const [mail] = send.mock.calls[0] as unknown as [{ to: string; subject: string; text: string }];
    expect(mail.to).toBe('platform_admin');
    expect(mail.subject).toBe('[Litljómi CMS] New editor: Acme');
    for (const part of ['Tenant: Acme', 'Editor: Ég Sjálf <me@example.is>', 'Invited by: ended-now@example.is (no name)', 'Accepted: 15. des. 2026, 10:05']) expect(mail.text).toContain(part);
  });

  it('a notice that cannot be sent throws nothing, and is logged without an address', async () => {
    const { deps } = setup({ send: () => Promise.reject(new Error('me@example.is')) });
    await expect(notifyAccepted(deps, { tenantName: 'Acme', invitedBy: GONE, acceptedAt: row.accepted_at, editor: { id: ME.id, email: 'me@example.is', name: null } })).resolves.toBeUndefined();
    expect(JSON.stringify(errors.mock.calls)).not.toContain('me@example.is');
  });

  it.each(['not_found', 'already_member'])('%s carries nothing to notify about', async (result) => {
    const { deps } = setup({ rpc: { invitation_accept: { result, tenant_slug: 'acme' } } });
    expect(await acceptInvitation(deps, INVITATION)).not.toHaveProperty('acceptance');
  });
});

describe('tenantPeople', () => {
  const members = { members: [ME.id, HIDDEN.id, NAMED.id, NAMELESS.id, GONE], invitations: [], revoked: [ENDED.id] };

  it("names the tenant's editors for the start page: no addresses, Litljómi's accounts unnamed, deleted ones out", async () => {
    const { deps, rpc } = setup({ rpc: { invitation_list: members } });
    const answer = await tenantPeople(deps, 'acme');
    expect(answer).toEqual({
      ok: true,
      you: ME.id,
      people: [
        { id: ME.id, name: 'Ég Sjálf', litljomi: false },
        { id: HIDDEN.id, name: null, litljomi: true },
        { id: NAMED.id, name: 'Jóna Jónsdóttir', litljomi: false },
        { id: NAMELESS.id, name: null, litljomi: false },
      ],
      invitations: 0,
    });
    expect(JSON.stringify(answer)).not.toContain('@');
    expect(rpc).toHaveBeenCalledExactlyOnceWith('invitation_list', { p_tenant_id: TENANT.id, p_actor: ME.id });
  });

  it('counts the open invitations, not the expired ones, and gives no address of them', async () => {
    const invitations = [
      { id: uuid(20), email: 'a@example.is', requested_at: '2026-12-15T10:00:00Z', delivery: 'sent', expired: false },
      { id: uuid(21), email: 'b@example.is', requested_at: '2026-12-01T10:00:00Z', delivery: 'sent', expired: true },
      { id: uuid(22), email: 'c@example.is', requested_at: '2026-12-16T10:00:00Z', delivery: 'failed', expired: false },
    ];
    const answer = await tenantPeople(setup({ rpc: { invitation_list: { ...members, invitations } } }).deps, 'acme');
    expect(answer).toMatchObject({ ok: true, invitations: 2 });
    expect(JSON.stringify(answer)).not.toContain('@');
  });

  it("gives no name to an account of Litljómi's, and takes no mark an account writes on itself", async () => {
    const own = { ...HIDDEN, user_metadata: { full_name: 'Starfsmaður' } };
    const self = { ...NAMED, user_metadata: { ...NAMED.user_metadata, litljomi_account: true } };
    const { deps } = setup({ accounts: [own, self], rpc: { invitation_list: { members: [own.id, self.id], invitations: [], revoked: [] } } });
    expect(await tenantPeople(deps, 'acme')).toMatchObject({ people: [{ id: own.id, name: null, litljomi: true }, { id: self.id, name: 'Jóna Jónsdóttir', litljomi: false }] });
  });

  it('is refused when the database says the actor is no member', async () => {
    expect(await tenantPeople(setup({ rpc: { invitation_list: null } }).deps, 'acme')).toEqual({ ok: false, code: 'error' });
  });
});
