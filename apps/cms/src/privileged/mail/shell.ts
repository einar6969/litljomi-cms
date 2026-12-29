import 'server-only';

/**
 * The one look of the mails the CMS sends to a client's people: Auth's invitation's
 * (supabase/templates/invite.html), which the invitation to an existing account has had since decision 94
 * and which the editor mails of decision 113.3 share. A card with Litljómi's name, a small line above the
 * heading, the heading, one or more paragraphs, at most one button with its address written out under
 * it, and a footer. Beside it the same words as plain text.
 *
 * Everything that is put in is escaped; the only markup is this file's. A link carries
 * `clicktracking="off"`, as the templates do: its address is never rewritten by the mail service.
 */
export type MailContent = {
  /** The subject line, which is also the heading. */
  subject: string;
  /** The small line above the heading. */
  eyebrow: string;
  paragraphs: readonly string[];
  /** The one button: an absolute address of the CMS's own, and its words. */
  action?: { label: string; href: string };
  /** The lines under the card. */
  footer: readonly string[];
};

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** What every mail of the CMS to a client's person ends with. */
export const AUTOMATIC = 'Litljómi vefstjórn. Þessi póstur var sendur sjálfvirkt; ekki svara honum.';

export function mailHtml({ subject, eyebrow, paragraphs, action, footer }: MailContent): string {
  const link = action === undefined ? '' : escapeHtml(action.href);
  const body = paragraphs
    .map((p, i) => `<p class="ink" style="margin:${i === 0 ? '22px' : '16px'} 0 0 0;font-size:17px;line-height:26px;color:#1a1916;">${escapeHtml(p)}</p>`)
    .join('\n');
  const button =
    action === undefined
      ? ''
      : `
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:32px 0 0 0;"><tr><td bgcolor="#8ed462" style="background-color:#8ed462;border-radius:8px;"><a clicktracking="off" href="${link}" style="display:inline-block;padding:20px 28px;font-family:${FONT};font-size:13px;line-height:20px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#1a1916;text-decoration:none;border-radius:8px;">${escapeHtml(action.label)}&nbsp;&nbsp;&rarr;</a></td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:40px 0 0 0;"><tr><td class="mut line" style="padding:26px 0 0 0;border-top:1px solid #e7e5de;font-size:14px;line-height:22px;color:#64635b;">Virkar hnappurinn ekki? Afritaðu þennan hlekk í vafrann þinn:<br><a clicktracking="off" href="${link}" class="ink" style="color:#1a1916;text-decoration:underline;word-break:break-all;">${link}</a></td></tr></table>`;
  return `<!doctype html>
<html lang="is">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(subject)}</title>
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
<body class="bg" style="margin:0;padding:0;background-color:#f3f2ef;font-family:${FONT};color:#1a1916;">
<table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f2ef;">
<tr><td align="center" style="padding:40px 16px 48px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;">
<tr><td class="card pad" bgcolor="#ffffff" style="padding:48px 48px 44px 48px;background-color:#ffffff;border-radius:12px;">
<div class="ink" style="font-size:22px;line-height:36px;font-weight:700;letter-spacing:-0.02em;color:#1a1916;">Litljómi</div>
<p class="mut eye" style="margin:62px 0 0 0;font-size:12px;line-height:16px;font-weight:700;letter-spacing:0.09em;text-transform:uppercase;color:#64635b;">${escapeHtml(eyebrow)}</p>
<h1 class="ink h" style="margin:14px 0 0 0;font-size:36px;line-height:42px;font-weight:600;letter-spacing:-0.02em;color:#1a1916;">${escapeHtml(subject)}</h1>
${body}${button}
</td></tr>
<tr><td class="mut" style="padding:22px 8px 0 8px;font-size:12px;line-height:20px;color:#64635b;">${footer.map(escapeHtml).join('<br>')}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

/** The same words as plain text: the paragraphs, the button's address on a line of its own, the footer. */
export function mailText({ paragraphs, action, footer }: MailContent): string {
  return `${[...paragraphs, ...(action === undefined ? [] : [action.href])].join('\n\n')}\n\n${footer.join('\n')}\n`;
}
