// The one function editor mail goes through (decision 113.3; privileged/mail/editor-mail.ts): whom a mail
// goes to and from, what is recorded, what is alerted and what is never logged. What the database
// refuses is in supabase/tests/database/142_editor_mail; the whole path is in the integration tests.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { claimHelpRequest, claimMail, mailCanBeSent, sendEditorMail } = await import('../editor-mail');
type Claim = import('../editor-mail').MailClaim;

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TENANT = uuid(1);
const USER = { id: uuid(2), email: 'Ritstjori@Example.is', email_confirmed_at: '2026-12-01T10:00:00Z', user_metadata: { full_name: 'Rita  Ritstjóri' } };
const CONFIG = { host: 'smtp.example.is', port: 587, secure: false, requireTLS: true, auth: null, from: 'status@example.is', to: ['ops@example.is'] };
const NOW = Date.parse('2026-12-29T12:00:00Z');
const claim = (over: Partial<Claim> = {}): Claim => ({ id: uuid(9), attempt: 1, kind: 'publish_unconfirmed', tenantId: TENANT, userId: USER.id, ...over });

function setup(over: { user?: unknown; authError?: unknown; finish?: unknown; send?: () => Promise<void>; config?: unknown; rpc?: Record<string, unknown> } = {}) {
  const rpc = vi.fn(async (fn: string, _args: Record<string, unknown>) => {
    const answer = fn === 'editor_mail_finish' ? ('finish' in over ? over.finish : 'sent') : over.rpc?.[fn];
    return answer instanceof Error ? { data: null, error: { code: answer.message, message: 'secret detail' } } : { data: answer, error: null };
  });
  const getUserById = vi.fn(async (_id: string) =>
    over.authError ? { data: { user: null }, error: over.authError } : 'user' in over && over.user === null ? { data: { user: null }, error: { status: 404 } } : { data: { user: 'user' in over ? over.user : USER }, error: null },
  );
  const send = vi.fn<(envelope: unknown, mail: unknown) => Promise<void>>(over.send ?? (async () => undefined));
  const raise = vi.fn<(event: string, details: Record<string, unknown>) => Promise<void>>(async () => undefined);
  const db = { rpc, auth: { admin: { getUserById } } } as never;
  const config = vi.fn(() => ('config' in over ? over.config : CONFIG) as never);
  return { deps: { db, now: () => NOW, send, config, raise }, rpc, getUserById, send, raise };
}
const finished = (s: ReturnType<typeof setup>) => s.rpc.mock.calls.filter(([fn]) => fn === 'editor_mail_finish').map(([, args]) => args);

const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
beforeEach(() => {
  errors.mockClear();
  vi.unstubAllEnvs();
});
const logged = () => JSON.stringify(errors.mock.calls);

describe('the recipient', () => {
  it("is the claim's account as Auth has it now: the composer and its caller name no address", async () => {
    const s = setup();
    const compose = vi.fn((_account: unknown) => ({ to: 'account' as const, subject: 'S', text: 'T', html: '<p>T</p>' }));
    expect(await sendEditorMail(s.deps, claim(), compose)).toBe('sent');
    expect(s.getUserById.mock.calls).toEqual([[USER.id]]);
    expect(compose).toHaveBeenCalledWith({ email: 'ritstjori@example.is', name: 'Rita Ritstjóri' });
    expect(s.send).toHaveBeenCalledWith({ ...CONFIG, to: ['ritstjori@example.is'] }, { subject: 'S', text: 'T', html: '<p>T</p>' });
    expect(finished(s)).toEqual([{ p_id: uuid(9), p_attempt: 1, p_sent: true, p_now: '2026-12-29T12:00:00.000Z' }]);
  });

  it("goes from the notifications' sender when one is set, never to the alerts' recipient", async () => {
    vi.stubEnv('CMS_NOTIFY_EMAIL_FROM', 'notifications@example.is');
    const s = setup();
    await sendEditorMail(s.deps, claim(), () => ({ to: 'account', subject: 'S', text: 'T' }));
    expect(s.send.mock.calls[0]![0]).toMatchObject({ from: 'notifications@example.is', to: ['ritstjori@example.is'] });
  });

  it.each([
    ['is deleted', { user: null }],
    ['has no address', { user: { ...USER, email: '' } }],
    ['has an address Auth has not confirmed', { user: { ...USER, email_confirmed_at: null } }],
  ])('gets nothing when the account %s, and the mail is recorded as failed', async (_what, over) => {
    const s = setup({ ...over, finish: 'retry' });
    const compose = vi.fn();
    expect(await sendEditorMail(s.deps, claim(), compose)).toBe('no_recipient');
    expect(compose).not.toHaveBeenCalled();
    expect(s.send).not.toHaveBeenCalled();
    expect(finished(s)).toEqual([expect.objectContaining({ p_sent: false })]);
  });

  it('gets nothing when Auth cannot be read', async () => {
    const s = setup({ authError: { status: 500, message: 'ritstjori@example.is not readable' }, finish: 'retry' });
    expect(await sendEditorMail(s.deps, claim(), vi.fn())).toBe('retry');
    expect(s.send).not.toHaveBeenCalled();
    expect(logged()).toContain('auth_500');
    expect(logged()).not.toContain('example.is');
  });
});

describe('a request for help', () => {
  it("goes to Litljómi's help address, from the internal sender, with the editor as Reply-To", async () => {
    vi.stubEnv('CMS_NOTIFY_EMAIL_FROM', 'notifications@example.is');
    const s = setup();
    expect(await sendEditorMail(s.deps, claim({ kind: 'help_request' }), () => ({ to: 'operator', subject: 'Beiðni', text: 'Hjálp' }))).toBe('sent');
    expect(s.send).toHaveBeenCalledWith({ ...CONFIG, from: 'status@example.is', to: ['einsi@vefstjorn.is'] }, { subject: 'Beiðni', text: 'Hjálp', replyTo: 'ritstjori@example.is' });
  });

  it('a mail to the editor has no Reply-To', async () => {
    const s = setup();
    await sendEditorMail(s.deps, claim(), () => ({ to: 'account', subject: 'S', text: 'T' }));
    expect(s.send.mock.calls[0]![1]).not.toHaveProperty('replyTo');
  });
});

describe('what becomes of a failure', () => {
  const smtpDown = async () => {
    throw Object.assign(new Error('connect ECONNREFUSED to ritstjori@example.is'), { code: 'ECONNECTION' });
  };

  it('with attempts left: recorded, to be tried again, and nobody is alerted', async () => {
    const s = setup({ send: smtpDown, finish: 'retry' });
    expect(await sendEditorMail(s.deps, claim(), () => ({ to: 'account', subject: 'S', text: 'T' }))).toBe('retry');
    expect(finished(s)).toEqual([expect.objectContaining({ p_attempt: 1, p_sent: false })]);
    expect(s.raise).not.toHaveBeenCalled();
  });

  it('for good: the operator is alerted, with ids and a code and nothing else', async () => {
    const s = setup({ send: smtpDown, finish: 'failed' });
    expect(await sendEditorMail(s.deps, claim({ attempt: 3 }), () => ({ to: 'account', subject: 'S', text: 'T' }))).toBe('failed');
    expect(s.raise.mock.calls).toEqual([['editor_mail.failed', { tenantId: TENANT, mailId: uuid(9), kind: 'publish_unconfirmed', code: 'ECONNECTION', attempts: 3 }]]);
  });

  it('never logs an address, a subject or a text: the code alone', async () => {
    const s = setup({ send: smtpDown, finish: 'retry' });
    await sendEditorMail(s.deps, claim(), () => ({ to: 'account', subject: 'Leyndarmál', text: 'Texti ritstjóra' }));
    expect(logged()).toContain('ECONNECTION');
    for (const secret of ['example.is', 'Leyndarmál', 'Texti', 'ECONNREFUSED']) expect(logged()).not.toContain(secret);
  });

  it('a composer that throws sends nothing and is a failure like any other', async () => {
    const s = setup({ finish: 'retry' });
    const outcome = await sendEditorMail(s.deps, claim(), () => {
      throw new Error('no CMS address');
    });
    expect(outcome).toBe('retry');
    expect(s.send).not.toHaveBeenCalled();
  });

  it('without the SMTP settings: nothing is read or sent, and it is a failure', async () => {
    const s = setup({ config: null, finish: 'retry' });
    expect(await sendEditorMail(s.deps, claim(), vi.fn())).toBe('retry');
    expect(s.getUserById).not.toHaveBeenCalled();
    expect(s.send).not.toHaveBeenCalled();
    expect(logged()).toContain('not_configured');
  });

  it('never throws, whatever fails: the sending, its record and the alert', async () => {
    const s = setup({ send: smtpDown, finish: new Error('57014') });
    await expect(sendEditorMail(s.deps, claim(), () => ({ to: 'account', subject: 'S', text: 'T' }))).resolves.toBe('failed');
    expect(s.raise).not.toHaveBeenCalled();
    const alerting = setup({ send: smtpDown, finish: 'failed' });
    alerting.raise.mockRejectedValueOnce(new Error('no database'));
    await expect(sendEditorMail(alerting.deps, claim(), () => ({ to: 'account', subject: 'S', text: 'T' }))).resolves.toBe('failed');
  });

  it('a mail that went out is sent, even when recording it fails: the row stays claimed, so it is never sent twice', async () => {
    const s = setup({ finish: new Error('57014') });
    expect(await sendEditorMail(s.deps, claim(), () => ({ to: 'account', subject: 'S', text: 'T' }))).toBe('sent');
    expect(s.send).toHaveBeenCalledTimes(1);
    expect(logged()).not.toContain('secret detail');
  });

  it('a record another process has taken over (stale) changes nothing of what happened', async () => {
    expect(await sendEditorMail(setup({ finish: 'stale' }).deps, claim(), () => ({ to: 'account', subject: 'S', text: 'T' }))).toBe('sent');
  });
});

describe('the claims', () => {
  const CLAIMED = { result: 'claimed', id: uuid(9), attempt: 2, tenant_id: TENANT, tenant_slug: 'bakari', tenant_name: 'Bakaríið', user_id: USER.id };

  it('a publish: whom it is to and what it is about are the database\'s answer; the caller gives a kind, a request and the clock', async () => {
    const s = setup({ rpc: { editor_mail_claim: { ...CLAIMED, entry_id: uuid(7), entry_type: 'frettir', entry_title: 'Jól' } } });
    expect(await claimMail(s.deps, 'publish_unconfirmed', uuid(5))).toEqual({
      id: uuid(9), attempt: 2, kind: 'publish_unconfirmed', tenantId: TENANT, userId: USER.id, tenantSlug: 'bakari', tenantName: 'Bakaríið',
      entry: { id: uuid(7), type: 'frettir', title: 'Jól' },
    });
    expect(s.rpc.mock.calls).toEqual([['editor_mail_claim', { p_kind: 'publish_unconfirmed', p_subject_id: uuid(5), p_now: '2026-12-29T12:00:00.000Z' }]]);
  });

  it('a receipt has no entry', async () => {
    const s = setup({ rpc: { editor_mail_claim: CLAIMED } });
    expect(await claimMail(s.deps, 'help_receipt', uuid(5))).toMatchObject({ kind: 'help_receipt', entry: null });
  });

  it.each(['duplicate', 'feature_off', 'tenant_inactive', 'not_member', 'superseded', 'no_first_mail', 'not_found'])('%s: no claim, so nothing is sent', async (result) => {
    expect(await claimMail(setup({ rpc: { editor_mail_claim: { result } } }).deps, 'publish_resolved', uuid(5))).toBeNull();
  });

  it('an answer it does not know is an error, never a claim', async () => {
    await expect(claimMail(setup({ rpc: { editor_mail_claim: { result: 'ok' } } }).deps, 'publish_resolved', uuid(5))).rejects.toThrow();
    await expect(claimMail(setup({ rpc: { editor_mail_claim: new Error('42501') } }).deps, 'publish_resolved', uuid(5))).rejects.toThrow('42501');
  });

  it('a request for help: the tenant and the actor the caller verified, and the request\'s own id', async () => {
    const s = setup({ rpc: { editor_mail_claim_help: { result: 'claimed', id: uuid(9), subject_id: uuid(8), attempt: 1 } } });
    expect(await claimHelpRequest(s.deps.db, TENANT, USER.id)).toEqual({ result: 'claimed', requestId: uuid(8), claim: { id: uuid(9), attempt: 1, kind: 'help_request', tenantId: TENANT, userId: USER.id } });
    expect(s.rpc.mock.calls).toEqual([['editor_mail_claim_help', { p_tenant_id: TENANT, p_actor: USER.id }]]);
    for (const result of ['rate_limited', 'feature_off', 'tenant_inactive', 'not_found']) {
      expect(await claimHelpRequest(setup({ rpc: { editor_mail_claim_help: { result } } }).deps.db, TENANT, USER.id)).toEqual({ result });
    }
  });
});

it('mail can be sent only with the SMTP settings complete', () => {
  expect(mailCanBeSent(() => CONFIG as never)).toBe(true);
  expect(mailCanBeSent(() => null)).toBe(false);
  expect(
    mailCanBeSent(() => {
      throw new Error('CMS_ALERT_EMAIL_FROM is not set');
    }),
  ).toBe(false);
});
