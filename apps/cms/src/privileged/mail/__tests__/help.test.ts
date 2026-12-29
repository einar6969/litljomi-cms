// A request for help (SV-01; decision 113.3; privileged/mail/help.ts): the order of the checks, what
// reaches the secret key, the context the server makes of what the page sent, what the two mails say
// and what is never stored or logged. The database's rules are in supabase/tests/database/142_editor_mail,
// and the whole path against the local stack in help.integration.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { helpText, requestHelp, tenantPath } = await import('../help');
const { helpReceiptMail, helpRequestMail } = await import('../help-mail');
const { HELP_TEXT_MAX } = await import('@/lib/help-request');

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TENANT = { id: uuid(1), slug: 'bakari', name: 'Bakaríið', status: 'active' };
const ME = { id: uuid(2), email: 'Rita@Example.is', email_confirmed_at: 'x', user_metadata: { full_name: 'Rita Ritstjóri' } };
const ENTRY = uuid(7);
const CONFIG = { host: 'smtp.example.is', port: 587, secure: false, requireTLS: true, auth: null, from: 'status@example.is', to: ['ops@example.is'] };
const NOW = Date.parse('2026-12-29T14:05:00Z');
const TEXT = 'Myndin á forsíðunni birtist ekki.\nHvað geri ég?';
const INPUT = { text: TEXT, path: `/t/bakari/frettir/${ENTRY}`, width: 1440, height: 900, userAgent: 'Mozilla/5.0 (Macintosh) Safari/605.1.15' };

type Over = { user?: unknown; tenant?: unknown; claim?: unknown; receipt?: unknown; send?: (n: number) => Promise<void>; config?: unknown; entry?: unknown; entryError?: boolean; finish?: (sent: boolean) => string };
function setup(over: Over = {}) {
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    if (fn === 'editor_mail_claim_help') return { data: 'claim' in over ? over.claim : { result: 'claimed', id: uuid(20), subject_id: uuid(21), attempt: 1 }, error: null };
    if (fn === 'editor_mail_claim')
      return { data: 'receipt' in over ? over.receipt : { result: 'claimed', id: uuid(22), attempt: 1, tenant_id: TENANT.id, tenant_slug: 'bakari', tenant_name: 'Bakaríið', user_id: ME.id }, error: null };
    return { data: over.finish ? over.finish(args.p_sent as boolean) : args.p_sent ? 'sent' : 'failed', error: null };
  });
  const getUserById = vi.fn(async () => ({ data: { user: ME }, error: null }));
  const admin = vi.fn(() => ({ rpc, auth: { admin: { getUserById } } }) as never);
  // The editor's own client: `my_tenants` for the tenant, `entry_list` for the entry.
  const reads: { table: string; filters: [string, unknown][] }[] = [];
  const editor = {
    auth: { getUser: vi.fn(async () => ({ data: { user: 'user' in over ? over.user : ME }, error: null })) },
    from: vi.fn((table: string) => {
      const read = { table, filters: [] as [string, unknown][] };
      reads.push(read);
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => (read.filters.push([column, value]), chain),
        maybeSingle: async () =>
          table === 'my_tenants'
            ? { data: 'tenant' in over ? over.tenant : TENANT, error: null }
            : over.entryError
              ? { data: null, error: { code: '57014' } }
              : { data: 'entry' in over ? over.entry : { id: ENTRY, type: 'frettir' }, error: null },
      };
      return chain;
    }),
  } as never;
  let sends = 0;
  const send = vi.fn(async (_envelope: unknown, _mail: unknown) => over.send?.(++sends));
  const raise = vi.fn(async () => undefined);
  const deps = { editor, admin, send, raise, now: () => NOW, config: () => ('config' in over ? over.config : CONFIG) as never };
  const calls = (fn: string) => rpc.mock.calls.filter(([name]) => name === fn).map(([, args]) => args);
  return { deps, rpc, admin, send, raise, reads, calls, getUserById };
}
const mails = (s: ReturnType<typeof setup>) => s.send.mock.calls.map(([envelope, mail]) => ({ ...(envelope as { from: string; to: string[] }), ...(mail as { subject: string; text: string; html?: string; replyTo?: string }) }));

const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
beforeEach(() => {
  errors.mockClear();
  vi.stubEnv('CMS_PUBLIC_URL', 'https://cms.example.is');
  vi.stubEnv('CMS_NOTIFY_EMAIL_FROM', 'notifications@example.is');
});

describe('a request', () => {
  it('reaches Litljómi as one mail that can be answered, with its context, and the editor gets one receipt', async () => {
    const s = setup();
    expect(await requestHelp(s.deps, 'bakari', INPUT)).toEqual({ ok: true });
    const [request, receipt, ...more] = mails(s);
    expect(more).toEqual([]);
    expect(request).toMatchObject({ from: 'status@example.is', to: ['einsi@vefstjorn.is'], replyTo: 'rita@example.is', subject: 'Beiðni um aðstoð: Bakaríið' });
    expect(request!.html).toBeUndefined();
    expect(request!.text).toBe(
      [
        'Rita Ritstjóri (rita@example.is) sendi þessa beiðni úr vefstjórn Bakaríið:',
        '',
        'Myndin á forsíðunni birtist ekki.',
        'Hvað geri ég?',
        '',
        '-- ',
        'Vefur: Bakaríið (bakari)',
        `Síða: https://cms.example.is/t/bakari/frettir/${ENTRY}`,
        `Færsla: frettir, ${ENTRY}`,
        'Vafri: Mozilla/5.0 (Macintosh) Safari/605.1.15',
        'Gluggi: 1440 × 900',
        'Sent: 29. des. 2026, 14:05 (íslenskur tími)',
        '',
      ].join('\n'),
    );
    expect(receipt).toMatchObject({ from: 'notifications@example.is', to: ['rita@example.is'], subject: 'Beiðnin þín er komin til Litljóma' });
    expect(receipt!.replyTo).toBeUndefined();
  });

  it('is claimed for the verified account in the resolved tenant, and its receipt by the request the database made', async () => {
    const s = setup();
    await requestHelp(s.deps, 'bakari', INPUT);
    expect(s.calls('editor_mail_claim_help')).toEqual([{ p_tenant_id: TENANT.id, p_actor: ME.id }]);
    expect(s.calls('editor_mail_claim')).toEqual([{ p_kind: 'help_receipt', p_subject_id: uuid(21), p_now: '2026-12-29T14:05:00.000Z' }]);
    expect(s.calls('editor_mail_finish').map((a) => [a.p_id, a.p_sent])).toEqual([[uuid(20), true], [uuid(22), true]]);
  });

  it('gives the database nothing of what was written: ids, a kind and a clock only', async () => {
    const s = setup();
    await requestHelp(s.deps, 'bakari', INPUT);
    const sentToDatabase = JSON.stringify(s.rpc.mock.calls);
    for (const part of ['Myndin', 'forsíðunni', 'example.is', 'Mozilla', '/t/bakari', '1440']) expect(sentToDatabase).not.toContain(part);
  });
});

describe('who may ask', () => {
  it.each([
    ['nobody is signed in', { user: null }, 'auth'],
    ["the account's address is not confirmed", { user: { ...ME, email_confirmed_at: null } }, 'auth'],
    ['the tenant is not theirs, or does not exist', { tenant: null }, 'error'],
    ['the tenant is suspended', { tenant: { ...TENANT, status: 'suspended' } }, 'error'],
  ])('%s: refused before the secret key is touched', async (_what, over, code) => {
    const s = setup(over);
    expect(await requestHelp(s.deps, 'bakari', INPUT)).toEqual({ ok: false, code });
    expect(s.admin).not.toHaveBeenCalled();
    expect(s.send).not.toHaveBeenCalled();
  });

  it.each([
    ['the limit is reached', { result: 'rate_limited' }, 'rate_limited'],
    ['the switch is off', { result: 'feature_off' }, 'off'],
    ['the database finds no membership', { result: 'not_found' }, 'error'],
    ['the database finds the tenant suspended', { result: 'tenant_inactive' }, 'error'],
  ])('%s: the database refuses the claim, and nothing is sent', async (_what, claim, code) => {
    const s = setup({ claim });
    expect(await requestHelp(s.deps, 'bakari', INPUT)).toEqual({ ok: false, code });
    expect(s.send).not.toHaveBeenCalled();
  });

  it.each([['', 'empty'], ['  \n\t ', 'only spaces'], ['x'.repeat(HELP_TEXT_MAX + 1), 'too long']])('a text that is %2$s is refused before anything is read', async (text) => {
    const s = setup();
    expect(await requestHelp(s.deps, 'bakari', { ...INPUT, text })).toEqual({ ok: false, code: 'invalid' });
    expect(s.reads).toEqual([]);
    expect(s.admin).not.toHaveBeenCalled();
  });

  it('a text at the limit goes', async () => {
    expect(await requestHelp(setup().deps, 'bakari', { ...INPUT, text: `  ${'x'.repeat(HELP_TEXT_MAX)}\n` })).toEqual({ ok: true });
  });
});

describe('when it cannot be sent', () => {
  it('the request mail fails: the answer says so, there is no receipt, and the operator is alerted without the text', async () => {
    const s = setup({
      send: async () => {
        throw Object.assign(new Error(`could not send: ${TEXT}`), { code: 'ECONNECTION' });
      },
    });
    expect(await requestHelp(s.deps, 'bakari', INPUT)).toEqual({ ok: false, code: 'send_failed' });
    expect(s.send).toHaveBeenCalledTimes(1);
    expect(s.calls('editor_mail_claim')).toEqual([]);
    expect(s.calls('editor_mail_finish')).toEqual([expect.objectContaining({ p_id: uuid(20), p_sent: false })]);
    expect(s.raise.mock.calls).toEqual([['editor_mail.failed', { tenantId: TENANT.id, mailId: uuid(20), kind: 'help_request', code: 'ECONNECTION', attempts: 1 }]]);
    const logged = JSON.stringify(errors.mock.calls);
    for (const part of ['Myndin', 'example.is', '/t/bakari', 'Mozilla']) expect(logged).not.toContain(part);
  });

  it('without the SMTP settings: nothing is claimed, so the limit is not used up', async () => {
    const s = setup({ config: null });
    expect(await requestHelp(s.deps, 'bakari', INPUT)).toEqual({ ok: false, code: 'send_failed' });
    expect(s.admin).not.toHaveBeenCalled();
  });

  it('the receipt fails: the request has arrived, and the answer says so', async () => {
    const s = setup({
      send: async (n) => {
        if (n === 2) throw Object.assign(new Error('down'), { code: 'ETIMEDOUT' });
      },
      finish: (sent) => (sent ? 'sent' : 'retry'),
    });
    expect(await requestHelp(s.deps, 'bakari', INPUT)).toEqual({ ok: true });
    expect(s.calls('editor_mail_finish').map((a) => [a.p_id, a.p_sent])).toEqual([[uuid(20), true], [uuid(22), false]]);
    expect(s.raise).not.toHaveBeenCalled();
  });

  it('the receipt is refused by the database (the switch taken back meanwhile): the answer still stands', async () => {
    const s = setup({ receipt: { result: 'feature_off' } });
    expect(await requestHelp(s.deps, 'bakari', INPUT)).toEqual({ ok: true });
    expect(s.send).toHaveBeenCalledTimes(1);
  });

  it('the receipt can go after the answer: it is handed to `later`, and nothing waits for it', async () => {
    const s = setup();
    const tasks: (() => Promise<void>)[] = [];
    expect(await requestHelp({ ...s.deps, later: (task) => void tasks.push(task) }, 'bakari', INPUT)).toEqual({ ok: true });
    expect(s.send).toHaveBeenCalledTimes(1);
    await tasks[0]!();
    expect(s.send).toHaveBeenCalledTimes(2);
  });
});

describe('the context is the server\'s reading', () => {
  const requestText = async (over: Over, input: { text?: string; path?: unknown; width?: unknown; height?: unknown; userAgent?: string | null }) => {
    const s = setup(over);
    await requestHelp(s.deps, 'bakari', { ...INPUT, ...input } as never);
    return { text: mails(s)[0]!.text, s };
  };

  it('the entry is looked up with the editor\'s own session, within the tenant, by the id the path names', async () => {
    const { s } = await requestText({}, {});
    expect(s.reads.filter((r) => r.table === 'entry_list')).toEqual([{ table: 'entry_list', filters: [['tenant_id', TENANT.id], ['id', ENTRY]] }]);
  });

  it.each([
    ['an entry the editor cannot see, or another tenant\'s', { entry: null }],
    ['a read that fails', { entryError: true }],
  ])('%s is no entry, and the request still goes', async (_what, over) => {
    const { text } = await requestText(over, {});
    expect(text).not.toContain('Færsla:');
    expect(text).toContain(`Síða: https://cms.example.is/t/bakari/frettir/${ENTRY}`);
  });

  it.each(['/t/bakari', '/t/bakari/assets', '/t/bakari/account'])('%s is a page with no entry, and nothing is looked up', async (path) => {
    const { text, s } = await requestText({}, { path });
    expect(text).toContain(`Síða: https://cms.example.is${path}`);
    expect(text).not.toContain('Færsla:');
    expect(s.reads.filter((r) => r.table === 'entry_list')).toEqual([]);
  });

  it.each([
    ['another tenant\'s page', '/t/annar/frettir/x'],
    ['a tenant whose slug only starts the same', '/t/bakari2/frettir'],
    ['a page outside any tenant', '/account'],
    ['an address', 'https://evil.example/t/bakari'],
    ['a path with a query', '/t/bakari?next=//evil.example'],
    ['a path that climbs', '/t/bakari/../../login'],
    ['a path that climbs, encoded', '/t/bakari/%2e%2e/%2e%2e/console'],
    ['a line break', '/t/bakari\nBcc: x@example.is'],
    ['something that is no string', { toString: (): string => '/t/bakari' }],
    ['a very long path', `/t/bakari/${'a'.repeat(600)}`],
  ])('%s is no page of this tenant: unknown', async (_what, path) => {
    const { text, s } = await requestText({}, { path });
    expect(text).toContain('Síða: óþekkt');
    expect(text).not.toContain('Færsla:');
    expect(text).not.toContain('evil');
    expect(text).not.toContain('Bcc');
    expect(s.reads.filter((r) => r.table === 'entry_list')).toEqual([]);
  });

  it('the browser is one short printable line, whatever the header held', async () => {
    const { text } = await requestText({}, { userAgent: `Mozilla\r\nBcc: x@example.is\u0000 ${'a'.repeat(400)}` });
    const line = text.split('\n').find((l) => l.startsWith('Vafri: '))!;
    expect(line.startsWith('Vafri: Mozilla Bcc: x@example.is aaaa')).toBe(true);
    expect(line.length).toBe('Vafri: '.length + 300);
    expect(text.split('\n').filter((l) => l.startsWith('Bcc'))).toEqual([]);
  });

  it.each([[null, 900], [1440, 0], [1.5, 900], ['1440', 900], [1440, 1_000_000]])('a window of %s × %s is unknown', async (width, height) => {
    expect((await requestText({}, { width, height })).text).toContain('Gluggi: óþekktur');
  });

  it('no browser is said to be unknown', async () => {
    expect((await requestText({}, { userAgent: null })).text).toContain('Vafri: óþekktur');
  });

  it("without the CMS's own address the page is its path", async () => {
    vi.stubEnv('CMS_PUBLIC_URL', '');
    expect((await requestText({}, {})).text).toContain(`Síða: /t/bakari/frettir/${ENTRY}`);
  });
});

describe('the pieces', () => {
  it('the text keeps its lines and loses other control characters', () => {
    expect(helpText('  a\r\nb\rc\u0000\u0007d\te  ')).toBe('a\nb\ncd\te');
  });

  it('a path of the tenant is the tenant\'s start page or under it', () => {
    expect(tenantPath('bakari', '/t/bakari')).toBe('/t/bakari');
    expect(tenantPath('bakari', '/t/bakari/frettir/jol-2026')).toBe('/t/bakari/frettir/jol-2026');
    expect(tenantPath('bakari', '/t/bakari/')).toBeNull();
    expect(tenantPath('bakari', '/t/bakari/..')).toBeNull();
    expect(tenantPath('bakari', '/t/bak')).toBeNull();
    // An address may be encoded: a slug outside ASCII is.
    expect(tenantPath('bakari', '/t/bakari/frettir/j%C3%B3l')).toBe('/t/bakari/frettir/j%C3%B3l');
  });

  // The path becomes a link in the mail to Litljómi, and an address is resolved when it is opened: what
  // counts is the page it then leads to.
  it.each([
    '/t/bakari/%2e%2e/%2e%2e/console',
    '/t/bakari/%2E%2E/annar',
    '/t/bakari/.%2e/annar',
    '/t/bakari/%2e./annar',
    '/t/bakari/%2e%2e',
    '/t/bakari/%2e/frettir',
    '/t/bakari/./frettir',
    '/t/bakari/frettir/..',
    '/t/bakari/..%2f..%2fconsole',
    '/t/bakari/%2e%2e%2fannar',
    '/t/bakari/..%5cannar',
    '/t/bakari/%252e%252e/annar',
    '/t/bakari/fr%C3',
    '/t/bakari/100%',
    '/t/bakari/a%0d%0ab',
    '/t/bakari/a%00',
    '/t/%2e%2e/console',
    '//evil.example/t/bakari',
  ])('%s is no page of the tenant', (path) => {
    expect(tenantPath('bakari', path)).toBeNull();
  });

  it('a sender without a name is named by the address alone', () => {
    const mail = helpRequestMail('x', { tenantName: 'Acme', tenantSlug: 'acme', page: null, entry: null, browser: null, window: null, at: new Date(NOW) }, { email: 'a@example.is', name: null });
    expect(mail.text.startsWith('a@example.is sendi þessa beiðni úr vefstjórn Acme:\n\nx\n')).toBe(true);
    expect(mail.to).toBe('litljomi');
  });

  it('the receipt says that the request arrived, quotes nothing of it, links nowhere and carries no address', () => {
    const mail = helpReceiptMail('Bakarí <b>& Co</b>');
    expect(mail.to).toBe('account');
    expect(mail.text).toBe(
      'Beiðnin sem þú sendir úr vefstjórn Bakarí <b>& Co</b> er komin til Litljóma. Svarið berst þér í tölvupósti.\n\nLitljómi vefstjórn. Þessi póstur var sendur sjálfvirkt; ekki svara honum.\n',
    );
    expect(mail.html).toContain('vefstjórn Bakarí &#60;b&#62;&#38; Co&#60;/b&#62; er komin');
    expect(mail.html).not.toMatch(/<a /);
    for (const part of [mail.subject, mail.text, mail.html!]) expect(part).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[a-z]{2,}/);
  });
});
