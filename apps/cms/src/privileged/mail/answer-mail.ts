import 'server-only';
import { nameInText } from '@/editor/entry-name';
import { entryHref } from '@/editor/entry-url';
import type { ClaimedMail, EditorMail } from './editor-mail';
import { AUTOMATIC, mailHtml, mailText, type MailContent } from './shell';

const WHY = 'Þú færð þennan póst vegna þess að þú deildir forskoðun færslunnar.';

/**
 * The mail to the person who made a shared preview's link, when somebody has answered it (decision 113.3;
 * architecture §7.5). It says that an answer came and leads to it. Nothing the reader typed is in it, their
 * name included, nor what they answered: who has the link decides those words, and this goes out as our mail.
 */
export function answerMail(claim: Pick<ClaimedMail, 'tenantSlug' | 'tenantName' | 'entry'>, origin: URL): EditorMail {
  if (claim.entry === null) throw new Error('a mail about an answer needs its entry');
  const content: MailContent = {
    eyebrow: 'Forskoðun',
    subject: 'Svar við forskoðun',
    paragraphs: [
      `Þér barst svar við forskoðun á „${nameInText(claim.tenantSlug, claim.entry)}“ sem þú deildir af vefnum ${claim.tenantName}.`,
      'Opnaðu færsluna í vefstjórninni til að lesa svarið.',
    ],
    action: { label: 'Opna færsluna', href: new URL(entryHref(claim.tenantSlug, claim.entry.type, { id: claim.entry.id }), origin).href },
    footer: [WHY, AUTOMATIC],
  };
  return { to: 'account', subject: content.subject, text: mailText(content), html: mailHtml(content) };
}
