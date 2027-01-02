import 'server-only';
import { nameInText } from '@/editor/entry-name';
import { entryHref } from '@/editor/entry-url';
import { t } from '@/i18n/is';
import type { ClaimedMail, EditorMail } from './editor-mail';
import { AUTOMATIC, mailHtml, mailText, type MailContent } from './shell';

/**
 * What the database found of a withdrawal whose time an editor had set (`api.editor_mail_withdrawals_due`).
 * `failed`: the request ended before it changed anything, so what was on the site is there still.
 * `unconfirmed`: it was committed an hour ago and a site has not yet shown that the entry is gone.
 */
export type WithdrawalOutcome = 'failed' | 'unconfirmed';

const WHY = 'Þú færð þennan póst vegna þess að þú valdir hvenær færslan færi af vefnum.';

/**
 * The mail to the editor who set the time, when the entry did not leave the site as they had asked (decision
 * 113.1). Nobody is looking when a set time comes, so this is said where they are. One mail, whatever comes
 * after; what the state is by then is on the entry. It names the entry by the title that was published (a
 * single page by its label), and claims nothing the proof does not show (§7.4).
 */
export function withdrawalMail(outcome: WithdrawalOutcome, claim: Pick<ClaimedMail, 'tenantSlug' | 'tenantName' | 'entry'>, origin: URL): EditorMail {
  if (claim.entry === null) throw new Error('a withdrawal mail needs its entry');
  const title = nameInText(claim.tenantSlug, claim.entry);
  const common = {
    eyebrow: t.publish.unpublish,
    action: { label: 'Opna færsluna', href: new URL(entryHref(claim.tenantSlug, claim.entry.type, { id: claim.entry.id }), origin).href },
    footer: [WHY, AUTOMATIC],
  };
  const content: MailContent =
    outcome === 'failed'
      ? {
          ...common,
          subject: 'Færslan fór ekki af vefnum',
          paragraphs: [
            `„${title}“ átti að fara af vefnum ${claim.tenantName} á þeim tíma sem þú valdir, en það tókst ekki. Ekkert breyttist á vefnum.`,
            `Opnaðu færsluna í vefstjórninni og veldu „${t.publish.unpublish}“ til að reyna aftur.`,
          ],
        }
      : {
          ...common,
          subject: 'Vefurinn hefur ekki staðfest að færslan sé farin',
          paragraphs: [
            `„${title}“ átti að fara af vefnum ${claim.tenantName} á þeim tíma sem þú valdir. Vefurinn hefur ekki enn staðfest að færslan sé farin þaðan.`,
            'Þú getur séð stöðuna á færslunni í vefstjórninni.',
          ],
        };
  return { to: 'account', subject: content.subject, text: mailText(content), html: mailHtml(content) };
}
