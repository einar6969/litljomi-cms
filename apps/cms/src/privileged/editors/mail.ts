import 'server-only';
import { publicOrigin } from '@/lib/public-origin';
import { formatDateTime } from '@/lib/icelandic-date';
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

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Where an existing account goes: it signs in, and then sees the invitation (app/invitation). */
const INVITATION_LINK = '/login?next=/invitation';

/**
 * The invitation for an address that already has an account. Its look is Auth's invitation's
 * (supabase/templates/invite.html); the copy is Einar's (2026-12-15).
 */
export function invitationMail(to: string, tenantName: string): InvitationMail {
  const origin = publicOrigin();
  if (origin === null) throw new Error('CMS_PUBLIC_URL is not set');
  const link = new URL(INVITATION_LINK, origin).href;
  const subject = 'Þér er boðið í Litljómi vefstjórn';
  const body = `Þér hefur verið boðið að gerast ritstjóri vefsins ${tenantName}. Skráðu þig inn til að samþykkja boðið.`;
  const ignore = 'Ef þú áttir ekki von á þessu boði geturðu hunsað þennan póst.';
  const automatic = 'Litljómi vefstjórn. Þessi póstur var sendur sjálfvirkt; ekki svara honum.';
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const html = `<!doctype html>
<html lang="is">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${subject}</title>
<style>
:root{color-scheme:light dark;}
@media (max-width:480px){
.pad{padding:32px 26px 30px 26px !important;}
.h{font-size:30px !important;line-height:35px !important;}
}
@media (prefers-color-scheme: dark){
.bg{background-color:#1a1916 !important;}
.card{background-color:#2a2a26 !important;}
.ink{color:#ffffff !important;}
.mut{color:#a3a199 !important;}
.eye{color:#8ed462 !important;}
.line{border-color:#3d3d38 !important;}
}
</style>
</head>
<body class="bg" style="margin:0;padding:0;background-color:#f3f2ef;font-family:${font};color:#1a1916;">
<table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f2ef;">
<tr><td align="center" style="padding:40px 16px 48px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;">
<tr><td class="card pad" bgcolor="#ffffff" style="padding:48px 48px 44px 48px;background-color:#ffffff;border-radius:12px;">
<div class="ink" style="font-size:22px;line-height:36px;font-weight:700;letter-spacing:-0.02em;color:#1a1916;">Litljómi</div>
<p class="mut eye" style="margin:62px 0 0 0;font-size:12px;line-height:16px;font-weight:700;letter-spacing:0.09em;text-transform:uppercase;color:#64635b;">Boð í vefstjórn</p>
<h1 class="ink h" style="margin:14px 0 0 0;font-size:36px;line-height:42px;font-weight:600;letter-spacing:-0.02em;color:#1a1916;">${subject}</h1>
<p class="ink" style="margin:22px 0 0 0;font-size:17px;line-height:26px;color:#1a1916;">${escapeHtml(body)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:32px 0 0 0;"><tr><td bgcolor="#8ed462" style="background-color:#8ed462;border-radius:8px;"><a clicktracking="off" href="${link}" style="display:inline-block;padding:20px 28px;font-family:${font};font-size:13px;line-height:20px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#1a1916;text-decoration:none;border-radius:8px;">Skrá inn&nbsp;&nbsp;&rarr;</a></td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:40px 0 0 0;"><tr><td class="mut line" style="padding:26px 0 0 0;border-top:1px solid #e7e5de;font-size:14px;line-height:22px;color:#64635b;">Virkar hnappurinn ekki? Afritaðu þennan hlekk í vafrann þinn:<br><a clicktracking="off" href="${link}" class="ink" style="color:#1a1916;text-decoration:underline;word-break:break-all;">${link}</a></td></tr></table>
</td></tr>
<tr><td class="mut" style="padding:22px 8px 0 8px;font-size:12px;line-height:20px;color:#64635b;">${ignore}<br>${automatic}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  return { to, subject, text: `${body}\n\n${link}\n\n${ignore}\n${automatic}\n`, html };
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
