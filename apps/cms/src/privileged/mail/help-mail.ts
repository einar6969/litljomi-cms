import 'server-only';
import { formatDateTime } from '@/lib/icelandic-date';
import type { EditorMail, MailAccount } from './editor-mail';
import { AUTOMATIC, mailHtml, mailText, type MailContent } from './shell';

/**
 * The two mails of a request for help (SV-01; decision 113, point 3): the request itself, to Litljómi,
 * and the receipt, to the editor who sent it. Their words only; help.ts sends them.
 */

/** What the server knows of where the request was written. Every part is its own reading, or absent. */
export type HelpContext = {
  tenantName: string;
  tenantSlug: string;
  /** The page's address in the CMS, when the path is one of this tenant's pages. */
  page: string | null;
  /** The entry that page is of, as the editor's own session reads it: never its title or content. */
  entry: { id: string; type: string } | null;
  /** The request's own user agent. */
  browser: string | null;
  window: { width: number; height: number } | null;
  at: Date;
};

/**
 * The request, as Litljómi reads it and answers it: plain text only, so the editor's words are never
 * markup, in Icelandic, since the answer quotes it back to them. It goes to the help address with the
 * editor as Reply-To (editor-mail.ts). The editor's text is in the mail and stored nowhere.
 */
export function helpRequestMail(text: string, context: HelpContext, from: MailAccount): EditorMail {
  const who = from.name === null ? from.email : `${from.name} (${from.email})`;
  const lines = [
    `${who} sendi þessa beiðni úr vefstjórn ${context.tenantName}:`,
    '',
    text,
    '',
    '-- ',
    `Vefur: ${context.tenantName} (${context.tenantSlug})`,
    `Síða: ${context.page ?? 'óþekkt'}`,
    ...(context.entry === null ? [] : [`Færsla: ${context.entry.type}, ${context.entry.id}`]),
    `Vafri: ${context.browser ?? 'óþekktur'}`,
    `Gluggi: ${context.window === null ? 'óþekktur' : `${context.window.width} × ${context.window.height}`}`,
    `Sent: ${formatDateTime(context.at)} (íslenskur tími)`,
    '',
  ];
  return { to: 'litljomi', subject: `Beiðni um aðstoð: ${context.tenantName}`, text: lines.join('\n') };
}

/** The receipt (DRAFT until Einar approves the batch): that the request arrived. It quotes nothing of it. */
export function helpReceiptMail(tenantName: string): EditorMail {
  const content: MailContent = {
    subject: 'Beiðnin þín er komin til Litljóma',
    eyebrow: 'Aðstoð',
    paragraphs: [`Beiðnin sem þú sendir úr vefstjórn ${tenantName} er komin til Litljóma. Svarið berst þér í tölvupósti.`],
    footer: [AUTOMATIC],
  };
  return { to: 'account', subject: content.subject, text: mailText(content), html: mailHtml(content) };
}
