import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const sendSmtp = vi.fn();
vi.mock('../../worker/alert-email', async (original) => ({ ...(await original<typeof import('../../worker/alert-email')>()), sendSmtp }));
const { acceptedMail, invitationMail, mailIsConfigured, sendMail } = await import('../mail');

beforeEach(() => vi.stubEnv('CMS_PUBLIC_URL', 'https://cms.example.is'));

describe('the invitation for an existing account', () => {
  const invitation = () => invitationMail('x@example.is', 'Bakarí <b>& Co</b>');

  it('names the site in plain text and escaped in HTML, and links to sign-in twice, untracked, with no token', () => {
    const mail = invitation();
    expect(mail.text).toContain('Þér hefur verið boðið að gerast ritstjóri vefsins Bakarí <b>& Co</b>. Skráðu þig inn til að samþykkja boðið.');
    expect(mail.html).toContain('vefsins Bakarí &#60;b&#62;&#38; Co&#60;/b&#62;.');
    const links = [...mail.html!.matchAll(/<a ([^>]*)>/g)].map((m) => m[1]!);
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toContain('clicktracking="off"');
      expect(link).toContain('href="https://cms.example.is/login?next=/invitation"');
    }
    expect(mail.html).not.toMatch(/token/i);
  });

  // The two invitations look alike: Auth's template is the original, so a change of its look is made here too.
  it("has the look of Auth's invitation", () => {
    const mail = invitation();
    const template = readFileSync(new URL('../../../../../../supabase/templates/invite.html', import.meta.url), 'utf8');
    const styles = (html: string) => [/<style>[\s\S]*?<\/style>/.exec(html)![0], ...[...html.matchAll(/<(?:body|table|td|h1|div|p)\b[^>]*style="([^"]*)"/g)].map((m) => m[1]!)];
    expect(styles(mail.html!)).toEqual(styles(template));
    expect(/<title>(.*)<\/title>/.exec(template)![1]).toBe(mail.subject);
  });

  it('is not made without the CMS address', () => {
    vi.stubEnv('CMS_PUBLIC_URL', '');
    expect(() => invitationMail('x@example.is', 'Acme')).toThrow('CMS_PUBLIC_URL');
  });
});

it('a mail is never taken for sent when the SMTP is not configured', async () => {
  vi.stubEnv('CMS_ALERT_SMTP_HOST', '');
  await expect(sendMail(invitationMail('x@example.is', 'Acme'))).rejects.toThrow('CMS_ALERT_SMTP_HOST');
  expect(mailIsConfigured()).toBe(false);
  vi.stubEnv('CMS_ALERT_SMTP_HOST', 'smtp.example.is');
  vi.stubEnv('CMS_ALERT_EMAIL_FROM', '');
  expect(mailIsConfigured(), 'half configured').toBe(false);
});

describe('the sender', () => {
  const sentFrom = async (to: string) => {
    sendSmtp.mockClear();
    await sendMail({ to, subject: 's', text: 't' });
    return sendSmtp.mock.calls[0]![0].from;
  };
  beforeEach(() => {
    vi.stubEnv('CMS_ALERT_SMTP_HOST', 'smtp.example.is');
    vi.stubEnv('CMS_ALERT_EMAIL_FROM', 'status@example.is');
    vi.stubEnv('CMS_ALERT_EMAIL_TO', 'ops@example.is');
  });

  it("is the notifications' address to a person, and the alerts' to the platform admin", async () => {
    vi.stubEnv('CMS_NOTIFY_EMAIL_FROM', 'notifications@example.is');
    expect(await sentFrom('x@example.is')).toBe('notifications@example.is');
    expect(await sentFrom('platform_admin')).toBe('status@example.is');
  });

  it("is the alerts' address while no other is set", async () => {
    for (const unset of [undefined, '  ']) {
      vi.stubEnv('CMS_NOTIFY_EMAIL_FROM', unset);
      expect(await sentFrom('x@example.is')).toBe('status@example.is');
    }
  });
});

it('the notice says when the inviter could not be read', () => {
  const { text } = acceptedMail({ tenantName: 'Acme', invitedBy: 'id-1', acceptedAt: '2026-12-15T10:05:00Z', editor: { id: 'id-2', email: 'x@example.is', name: 'X' } }, null);
  expect(text).toContain('Invited by: account id-1 (could not be read)');
});
