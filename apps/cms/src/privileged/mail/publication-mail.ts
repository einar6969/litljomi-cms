import 'server-only';
import { nameInText } from '@/editor/entry-name';
import { entryHref } from '@/editor/entry-url';
import type { ClaimedMail, EditorMail } from './editor-mail';
import { AUTOMATIC, mailHtml, mailText, type MailContent } from './shell';

const WHY = 'Þú færð þennan póst vegna þess að þú valdir hvenær færslan yrði birt.';

/**
 * The mail to the editor who set the time, when the entry was not published as they had asked (decision 113.1
 * and 113.3): the request ended before it changed anything, so the site is as it was. Why is on the entry, whose words for it
 * are the form's. One that was published and not seen on the site has the publish's own mail.
 */
export function publicationMail(claim: Pick<ClaimedMail, 'tenantSlug' | 'tenantName' | 'entry'>, origin: URL): EditorMail {
  if (claim.entry === null) throw new Error('a publication mail needs its entry');
  const content: MailContent = {
    eyebrow: 'Birting',
    subject: 'Færslan birtist ekki',
    paragraphs: [
      `„${nameInText(claim.tenantSlug, claim.entry)}“ átti að birtast á vefnum ${claim.tenantName} á þeim tíma sem þú valdir, en það tókst ekki. Ekkert breyttist á vefnum.`,
      'Opnaðu færsluna í vefstjórninni til að sjá hvað kom í veg fyrir birtinguna og birta hana.',
    ],
    action: { label: 'Opna færsluna', href: new URL(entryHref(claim.tenantSlug, claim.entry.type, { id: claim.entry.id }), origin).href },
    footer: [WHY, AUTOMATIC],
  };
  return { to: 'account', subject: content.subject, text: mailText(content), html: mailHtml(content) };
}
