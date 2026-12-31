// The sweep's mail step (privileged/mail/due.ts; decision 113.3): what it sends of what the database
// lists, its bounds, and that it never throws. The listing is the database's
// (supabase/tests/database/142_editor_mail); the whole path is publish-mail.integration.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { MAILS_LISTED, MAILS_PER_SWEEP, MAIL_MARGIN_MS, sendDueMails } = await import('../due');
const { WorkerRpcError } = await import('../../worker/rpc');
const { SMTP_TIMEOUTS } = await import('../../worker/alert-email');

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TENANT = uuid(1);
const USER = { id: uuid(2), email: 'ritstjori@example.is', email_confirmed_at: 'x', user_metadata: {} };
const CONFIG = { host: 'smtp.example.is', port: 587, secure: false, requireTLS: true, auth: null, from: 'status@example.is', to: ['ops@example.is'] };
const NOW = Date.parse('2026-12-29T12:00:00Z');

/** A listed publish: confirmed on its two sites unless patched. */
const publish = (n: number, mail: 'publish_unconfirmed' | 'publish_resolved', patch: Record<string, unknown> = {}) => ({
  mail,
  request_id: uuid(100 + n),
  latest_request_id: uuid(100 + n),
  latest_action: 'publish',
  tenant_id: TENANT,
  entry_id: uuid(200 + n),
  action: 'publish',
  status: 'committed',
  error: null,
  requested_at: '2026-12-29T10:00:00Z',
  release_number: n,
  release_status: 'delivered',
  omitted: false,
  missing_assets: null,
  site_count: 2,
  sites_notified: 2,
  sites_live_ok: 2,
  sites_not_confirmed: 0,
  retries_exhausted: false,
  live_retrying: false,
  nothing_checked: false,
  sites_check_pending: 0,
  sites_check_unconfirmed: 0,
  content_requested_at: '2026-12-29T10:00:00Z',
  content_proof: null,
  ...patch,
});
const UNCONFIRMED = { sites_live_ok: 1, sites_not_confirmed: 1, live_retrying: true };
const GIVEN_UP = { sites_live_ok: 1, sites_not_confirmed: 1, retries_exhausted: true };

function setup(over: { due?: unknown; withdrawals?: unknown; publications?: unknown; answers?: unknown; claim?: (kind: string, subject: string) => unknown; send?: () => Promise<void>; config?: unknown; finish?: string } = {}) {
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'editor_mail_due') return over.due instanceof Error ? { data: null, error: { code: over.due.message, message: '' } } : { data: over.due ?? { publishes: [], receipts: [] }, error: null };
    if (fn === 'editor_mail_withdrawals_due') return over.withdrawals instanceof Error ? { data: null, error: { code: over.withdrawals.message, message: '' } } : { data: over.withdrawals ?? [], error: null };
    if (fn === 'editor_mail_publications_due') return over.publications instanceof Error ? { data: null, error: { code: over.publications.message, message: '' } } : { data: over.publications ?? [], error: null };
    if (fn === 'editor_mail_answers_due') return over.answers instanceof Error ? { data: null, error: { code: over.answers.message, message: '' } } : { data: over.answers ?? [], error: null };
    if (fn === 'editor_mail_claim') {
      const answer = over.claim?.(args.p_kind as string, args.p_subject_id as string) ?? {
        result: 'claimed', id: args.p_subject_id, attempt: 1, tenant_id: TENANT, tenant_slug: 'bakari', tenant_name: 'Bakaríið', user_id: USER.id,
        ...(args.p_kind === 'help_receipt' ? {} : { entry_id: uuid(7), entry_type: 'frettir', entry_title: 'Jól' }),
      };
      return { data: answer, error: null };
    }
    return { data: over.finish ?? 'sent', error: null };
  });
  const send = vi.fn<(envelope: unknown, mail: unknown) => Promise<void>>(over.send ?? (async () => undefined));
  const raise = vi.fn(async () => undefined);
  const db = { rpc, auth: { admin: { getUserById: vi.fn(async () => ({ data: { user: USER }, error: null })) } } } as never;
  const options = { now: () => NOW, send, raise, config: () => ('config' in over ? over.config : CONFIG) as never };
  const calls = (fn: string) => rpc.mock.calls.filter(([name]) => name === fn).map(([, args]) => args);
  return { db, options, rpc, send, raise, calls };
}
const subjects = (s: ReturnType<typeof setup>) => s.send.mock.calls.map(([, mail]) => (mail as { subject: string }).subject);

const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
vi.spyOn(console, 'info').mockImplementation(() => undefined);
beforeEach(() => {
  errors.mockClear();
  warnings.mockClear();
  vi.stubEnv('CMS_PUBLIC_URL', 'https://cms.example.is');
});

describe('what it sends', () => {
  it('asks the database what is due at its own clock, and nothing else when nothing is', async () => {
    const s = setup();
    await sendDueMails(s.db, s.options);
    expect(s.rpc.mock.calls).toEqual([
      ['editor_mail_due', { p_now: '2026-12-29T12:00:00.000Z', p_limit: MAILS_LISTED }],
      ['editor_mail_withdrawals_due', { p_now: '2026-12-29T12:00:00.000Z', p_limit: MAILS_LISTED }],
      ['editor_mail_publications_due', { p_now: '2026-12-29T12:00:00.000Z', p_limit: MAILS_LISTED }],
      ['editor_mail_answers_due', { p_now: '2026-12-29T12:00:00.000Z', p_limit: MAILS_LISTED }],
    ]);
    expect(s.send).not.toHaveBeenCalled();
  });

  it('the first mail to a publish the site has not confirmed, still trying or given up; none to one that is confirmed by now', async () => {
    const s = setup({ due: { publishes: [publish(1, 'publish_unconfirmed', UNCONFIRMED), publish(2, 'publish_unconfirmed'), publish(3, 'publish_unconfirmed', GIVEN_UP)], receipts: [] } });
    await sendDueMails(s.db, s.options);
    expect(s.calls('editor_mail_claim')).toEqual([
      { p_kind: 'publish_unconfirmed', p_subject_id: uuid(101), p_now: '2026-12-29T12:00:00.000Z' },
      { p_kind: 'publish_unconfirmed', p_subject_id: uuid(103), p_now: '2026-12-29T12:00:00.000Z' },
    ]);
    expect(subjects(s)).toEqual(['Vefurinn hefur ekki staðfest birtinguna', 'Vefurinn hefur ekki staðfest birtinguna']);
    expect((s.send.mock.calls[0]![1] as { text: string }).text).toContain('Kerfið reynir áfram sjálfkrafa.');
    expect((s.send.mock.calls[1]![1] as { text: string }).text).toContain('Kerfið reynir ekki aftur sjálfkrafa.');
    expect(s.send.mock.calls.map(([envelope]) => (envelope as { to: string[] }).to)).toEqual([['ritstjori@example.is'], ['ritstjori@example.is']]);
  });

  it('the second mail only to a publish that now reads „Birt á vef“: not while it is unconfirmed, given up on, or without a site', async () => {
    const s = setup({
      due: {
        publishes: [
          publish(1, 'publish_resolved', UNCONFIRMED),
          publish(2, 'publish_resolved', GIVEN_UP),
          publish(3, 'publish_resolved', { site_count: 0, sites_notified: 0, sites_live_ok: 0 }),
          publish(4, 'publish_resolved', { content_proof: 'pending' }),
          publish(5, 'publish_resolved'),
        ],
        receipts: [],
      },
    });
    await sendDueMails(s.db, s.options);
    expect(s.calls('editor_mail_claim')).toEqual([{ p_kind: 'publish_resolved', p_subject_id: uuid(105), p_now: '2026-12-29T12:00:00.000Z' }]);
    expect(subjects(s)).toEqual(['Vefurinn hefur staðfest birtinguna']);
  });

  it('nothing to a publish the database then refuses to claim: claimed already, superseded, the editor gone', async () => {
    const s = setup({ due: { publishes: [publish(1, 'publish_unconfirmed', UNCONFIRMED), publish(2, 'publish_unconfirmed', UNCONFIRMED)], receipts: [] }, claim: (_kind, subject) => (subject === uuid(101) ? { result: 'duplicate' } : undefined) });
    await sendDueMails(s.db, s.options);
    expect(s.send).toHaveBeenCalledTimes(1);
    expect(s.calls('editor_mail_finish')).toEqual([expect.objectContaining({ p_id: uuid(102), p_sent: true })]);
  });

  // Decision 113.1 and 113.3: a set time comes when nobody is looking.
  it('a mail about a withdrawal set in advance that did not go through, in the words of what the database found', async () => {
    const s = setup({ withdrawals: [{ request_id: uuid(401), outcome: 'failed' }, { request_id: uuid(402), outcome: 'unconfirmed' }] });
    await sendDueMails(s.db, s.options);
    expect(s.calls('editor_mail_claim')).toEqual([
      { p_kind: 'withdrawal_failed', p_subject_id: uuid(401), p_now: '2026-12-29T12:00:00.000Z' },
      { p_kind: 'withdrawal_failed', p_subject_id: uuid(402), p_now: '2026-12-29T12:00:00.000Z' },
    ]);
    expect(subjects(s)).toEqual(['Færslan fór ekki af vefnum', 'Vefurinn hefur ekki staðfest að færslan sé farin']);
    const [failed, unconfirmed] = s.send.mock.calls.map(([, mail]) => (mail as { text: string }).text);
    expect(failed).toContain('„Jól“ átti að fara af vefnum Bakaríið á þeim tíma sem þú valdir, en það tókst ekki.');
    expect(failed).toContain(`https://cms.example.is/t/bakari/frettir/${uuid(7)}`);
    // It claims neither that the entry is there still nor that it is gone.
    expect(unconfirmed).toContain('Vefurinn hefur ekki enn staðfest að færslan sé farin þaðan.');
  });

  it('a mail about a publication set in advance that did not go through: that nothing changed on the site, and where to see why', async () => {
    const s = setup({ publications: [{ request_id: uuid(501) }] });
    await sendDueMails(s.db, s.options);
    expect(s.calls('editor_mail_claim')).toEqual([{ p_kind: 'publication_failed', p_subject_id: uuid(501), p_now: '2026-12-29T12:00:00.000Z' }]);
    expect(subjects(s)).toEqual(['Færslan birtist ekki']);
    const { text } = s.send.mock.calls[0]![1] as { text: string };
    expect(text).toContain('„Jól“ átti að birtast á vefnum Bakaríið á þeim tíma sem þú valdir, en það tókst ekki. Ekkert breyttist á vefnum.');
    expect(text).toContain(`https://cms.example.is/t/bakari/frettir/${uuid(7)}`);
  });

  // Architecture §7.5: one mail to an answer, with nothing the reader typed.
  it('a mail about an answer to a shared preview: that it came, and where to read it', async () => {
    const s = setup({ answers: [{ answer_id: uuid(601) }, { answer_id: uuid(602) }] });
    await sendDueMails(s.db, s.options);
    expect(s.calls('editor_mail_claim')).toEqual([601, 602].map((n) => ({ p_kind: 'preview_answer', p_subject_id: uuid(n), p_now: '2026-12-29T12:00:00.000Z' })));
    expect(subjects(s)).toEqual(['Svar við forskoðun', 'Svar við forskoðun']);
    const { text } = s.send.mock.calls[0]![1] as { text: string };
    expect(text).toContain('Þér barst svar við forskoðun á „Jól“ sem þú deildir af vefnum Bakaríið.');
    expect(text).toContain(`https://cms.example.is/t/bakari/frettir/${uuid(7)}`);
  });

  it('counts those mails with the others: no more in one sweep than its limit', async () => {
    const many = Array.from({ length: MAILS_PER_SWEEP + 2 }, (_, n) => ({ request_id: uuid(400 + n), outcome: 'failed' }));
    const s = setup({ due: { publishes: [publish(1, 'publish_unconfirmed', UNCONFIRMED)], receipts: [] }, withdrawals: many });
    await sendDueMails(s.db, s.options);
    expect(s.send).toHaveBeenCalledTimes(MAILS_PER_SWEEP);
  });

  it('a database without the listing loses only those mails', async () => {
    const s = setup({ due: { publishes: [publish(1, 'publish_unconfirmed', UNCONFIRMED)], receipts: [] }, withdrawals: [], publications: [], answers: new Error('PGRST202') });
    await sendDueMails(s.db, s.options);
    expect(s.send).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
  });

  it('a receipt whose sending failed is tried again, with the words it had', async () => {
    const s = setup({ due: { publishes: [], receipts: [{ subject_id: uuid(301) }] } });
    await sendDueMails(s.db, s.options);
    expect(s.calls('editor_mail_claim')).toEqual([{ p_kind: 'help_receipt', p_subject_id: uuid(301), p_now: '2026-12-29T12:00:00.000Z' }]);
    expect(subjects(s)).toEqual(['Beiðnin þín er komin til Litljóma']);
  });
});

describe('its bounds', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => publish(i + 1, 'publish_unconfirmed', UNCONFIRMED));

  it(`sends at most ${MAILS_PER_SWEEP} in one sweep, publishes and receipts together`, async () => {
    const s = setup({ due: { publishes: many(4), receipts: [{ subject_id: uuid(301) }, { subject_id: uuid(302) }] } });
    await sendDueMails(s.db, s.options);
    expect(s.send).toHaveBeenCalledTimes(MAILS_PER_SWEEP);
    expect(s.calls('editor_mail_claim')).toHaveLength(MAILS_PER_SWEEP);
  });

  it('stops at the first mail that is not sent, and claims no more: the rest waits for the next sweep', async () => {
    const send = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(Object.assign(new Error('down'), { code: 'ECONNECTION' }));
    const s = setup({ due: { publishes: many(4), receipts: [{ subject_id: uuid(301) }] }, send, finish: undefined });
    s.rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'editor_mail_due') return { data: { publishes: many(4), receipts: [{ subject_id: uuid(301) }] }, error: null };
      if (fn === 'editor_mail_claim') return { data: { result: 'claimed', id: args.p_subject_id, attempt: 1, tenant_id: TENANT, tenant_slug: 'bakari', tenant_name: 'Bakaríið', user_id: USER.id, entry_id: uuid(7), entry_type: 'frettir', entry_title: 'Jól' }, error: null };
      return { data: args.p_sent ? 'sent' : 'retry', error: null };
    });
    await sendDueMails(s.db, s.options);
    expect(send).toHaveBeenCalledTimes(2);
    expect(s.calls('editor_mail_claim')).toHaveLength(2);
    expect(s.calls('editor_mail_finish').map((a) => a.p_sent)).toEqual([true, false]);
  });

  // The account is gone, or its address is not confirmed: nothing is wrong with the mail server.
  it('goes on after a mail that has nobody to go to, which still counts towards the most in one sweep', async () => {
    const s = setup({ due: { publishes: many(3), receipts: [] } });
    const getUserById = (s.db as unknown as { auth: { admin: { getUserById: ReturnType<typeof vi.fn> } } }).auth.admin.getUserById;
    getUserById.mockResolvedValueOnce({ data: { user: { ...USER, email_confirmed_at: null } }, error: null });
    await sendDueMails(s.db, s.options);
    expect(s.calls('editor_mail_finish').map((a) => a.p_sent)).toEqual([false, true, true]);

    const none = setup({ due: { publishes: many(7), receipts: [{ subject_id: uuid(301) }] } });
    (none.db as unknown as { auth: { admin: { getUserById: ReturnType<typeof vi.fn> } } }).auth.admin.getUserById.mockResolvedValue({ data: { user: { ...USER, email_confirmed_at: null } }, error: null });
    await sendDueMails(none.db, none.options);
    expect(none.calls('editor_mail_claim')).toHaveLength(MAILS_PER_SWEEP);
    expect(none.send).not.toHaveBeenCalled();
  });

  it('leaves more than a mail that times out at every step can take, and the record after it', () => {
    const slowest = Object.values(SMTP_TIMEOUTS).reduce((sum, ms) => sum + ms, 0);
    expect(slowest).toBe(35_000);
    expect(MAIL_MARGIN_MS).toBeGreaterThanOrEqual(slowest + 20_000);
  });

  it('does nothing without the SMTP settings: not even a question, so no mail is used up', async () => {
    const s = setup({ config: null, due: { publishes: many(2), receipts: [] } });
    await sendDueMails(s.db, s.options);
    expect(s.rpc).not.toHaveBeenCalled();
    const broken = setup({ due: { publishes: many(2), receipts: [] } });
    await sendDueMails(broken.db, {
      ...broken.options,
      config: () => {
        throw new Error('CMS_ALERT_EMAIL_FROM is not set');
      },
    });
    expect(broken.rpc).not.toHaveBeenCalled();
  });

  it("does nothing without the CMS's own address: the mail's link could not be written", async () => {
    vi.stubEnv('CMS_PUBLIC_URL', '');
    const s = setup({ due: { publishes: many(2), receipts: [] } });
    await sendDueMails(s.db, s.options);
    expect(s.rpc).not.toHaveBeenCalled();
    expect(warnings).toHaveBeenCalled();
  });

  it('is skipped when the run has no time left for a mail that times out', async () => {
    const s = setup({ due: { publishes: many(2), receipts: [] } });
    await sendDueMails(s.db, { ...s.options, runDeadline: Date.now() + MAIL_MARGIN_MS - 1_000 });
    expect(s.rpc).not.toHaveBeenCalled();
    await sendDueMails(s.db, { ...s.options, runDeadline: Date.now() + MAIL_MARGIN_MS + 60_000 });
    expect(s.send).toHaveBeenCalledTimes(2);
  });

  it('asks how much time is left before each mail, a receipt too, and claims none it might not finish', async () => {
    const start = Date.now();
    let clock = start;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    try {
      // Every mail goes out, but takes 20 s: the third would begin with too little left.
      const slow = async () => void (clock += 20_000);
      const s = setup({ due: { publishes: many(4), receipts: [] }, send: slow });
      await sendDueMails(s.db, { ...s.options, runDeadline: start + MAIL_MARGIN_MS + 30_000 });
      expect(s.send).toHaveBeenCalledTimes(2);
      expect(s.calls('editor_mail_claim')).toHaveLength(2);

      clock = start;
      const r = setup({ due: { publishes: many(1), receipts: [{ subject_id: uuid(301) }, { subject_id: uuid(302) }] }, send: slow });
      await sendDueMails(r.db, { ...r.options, runDeadline: start + MAIL_MARGIN_MS + 30_000 });
      expect(r.calls('editor_mail_claim')).toHaveLength(2);
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
  });
});

describe('it never fails the sweep', () => {
  it('a database without the function yet (the code deployed before its migration) is a warning', async () => {
    const s = setup({ due: new Error('PGRST202') });
    await expect(sendDueMails(s.db, s.options)).resolves.toBeUndefined();
    expect(warnings).toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(new WorkerRpcError('x', 'PGRST202', '').code).toBe('PGRST202');
  });

  it.each([
    ['the listing fails', { due: new Error('57014') }],
    ['the listing is not what it should be', { due: { publishes: 'no' } }],
    ['a column of a publish is not there', { due: { publishes: [publish(1, 'publish_unconfirmed', { ...UNCONFIRMED, sites_live_ok: undefined })], receipts: [] } }],
    ['a column of a publish is not what it should be', { due: { publishes: [publish(1, 'publish_unconfirmed', { ...UNCONFIRMED, site_count: '2' })], receipts: [] } }],
    ['a claim answers something unknown', { due: { publishes: [publish(1, 'publish_unconfirmed', UNCONFIRMED)], receipts: [] }, claim: () => ({ result: 'maybe' }) }],
  ])('%s: logged, nothing sent, nothing thrown', async (_what, over) => {
    const s = setup(over as never);
    await expect(sendDueMails(s.db, s.options)).resolves.toBeUndefined();
    expect(s.send).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalled();
  });
});
