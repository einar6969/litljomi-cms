import 'server-only';
import { publicOrigin } from '@/lib/public-origin';
import { formatDateTime } from '@/lib/icelandic-date';
import { AUTOMATIC, mailHtml, mailText, type MailContent } from '../mail/shell';
import { alertEmailConfig, sendSmtp } from '../worker/alert-email';
import type { Editor } from '@/account/editors';
import type { Acceptance } from './editors';

/**
 * The two emails of editor invitations that Auth doesn't send (decision 94), over the SMTP the alerts
 * use (CMS_ALERT_SMTP_*, worker/alert-email.ts). Neither carries a token or signs anybody in.
 *
 * The invitation goes to a client's person, from CMS_NOTIFY_EMAIL_FROM (unset: the alerts' sender);
 * the notice to the platform admin is internal and goes from the alerts' sender (decision 112).
 */
export type InvitationMail = {
  /** The one recipient, or the platform admin (CMS_ALERT_EMAIL_TO). */
  to: string | 'platform_admin';
  subject: string;
  text: string;
  html?: string;
};
export type SendMail = (mail: InvitationMail) => Promise<void>;

/** Whether the CMS's SMTP is configured, completely. */
export function mailIsConfigured(): boolean {
  try {
    return alertEmailConfig() !== null;
  } catch {
    return false;
  }
}

/** Sends over the CMS's SMTP; throws when it isn't configured, so that the caller never reports a mail as sent. */
export const sendMail: SendMail = async ({ to, ...email }) => {
  const config = alertEmailConfig();
  if (config === null) throw new Error('CMS_ALERT_SMTP_HOST is not set');
  const notifyFrom = process.env.CMS_NOTIFY_EMAIL_FROM?.trim() || config.from;
  await sendSmtp(to === 'platform_admin' ? config : { ...config, from: notifyFrom, to: [to] }, email);
};

/** Where an existing account goes: it signs in, and then sees the invitation (app/invitation). */
const INVITATION_LINK = '/login?next=/invitation';

/**
 * The invitation for an address that already has an account. Its look is Auth's invitation's
 * (supabase/templates/invite.html), from the shell the CMS's mails to editors share (mail/shell.ts); the
 * copy is Einar's (2026-12-15).
 */
export function invitationMail(to: string, tenantName: string): InvitationMail {
  const origin = publicOrigin();
  if (origin === null) throw new Error('CMS_PUBLIC_URL is not set');
  const content: MailContent = {
    subject: 'Þér er boðið í Litljómi vefstjórn',
    eyebrow: 'Boð í vefstjórn',
    paragraphs: [`Þér hefur verið boðið að gerast ritstjóri vefsins ${tenantName}. Skráðu þig inn til að samþykkja boðið.`],
    action: { label: 'Skrá inn', href: new URL(INVITATION_LINK, origin).href },
    footer: ['Ef þú áttir ekki von á þessu boði geturðu hunsað þennan póst.', AUTOMATIC],
  };
  return { to, subject: content.subject, text: mailText(content), html: mailHtml(content) };
}

const person = ({ name, email }: Pick<Editor, 'name' | 'email'>): string => (name === null ? `${email} (no name)` : `${name} <${email}>`);

/**
 * The notice to the platform admin, plain text, in the alerts' language. The name is the account's own
 * writing, so it stays out of the subject and beside the address; it is normalised to one line.
 */
export function acceptedMail({ tenantName, acceptedAt, editor, invitedBy }: Acceptance, inviter: Pick<Editor, 'name' | 'email'> | null): InvitationMail {
  return {
    to: 'platform_admin',
    subject: `[Litljómi CMS] New editor: ${tenantName}`,
    text: [
      'An invitation was accepted, and the person is now an editor.',
      '',
      `Tenant: ${tenantName}`,
      `Editor: ${person(editor)}`,
      `Invited by: ${inviter === null ? `account ${invitedBy} (could not be read)` : person(inviter)}`,
      `Accepted: ${formatDateTime(acceptedAt)} (Reykjavík)`,
      '',
      'This is sent once for each new editor. To end the access: docs/operations.md, section 5, "Revoke an editor".',
      '',
    ].join('\n'),
  };
}
