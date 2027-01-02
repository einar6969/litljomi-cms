import 'server-only';
import { nameInText } from '@/editor/entry-name';
import { entryHref } from '@/editor/entry-url';
import { displayState, type PublicationStatusRow } from '@/editor/publish/status';
import { t } from '@/i18n/is';
import type { ClaimedMail, EditorMail } from './editor-mail';
import { AUTOMATIC, mailHtml, mailText, type MailContent } from './shell';

/**
 * The mail when a publish did not arrive, and the one when it then did (SV-04; decision 113, point 3;
 * architecture §7.4): what a publish's state means for them, and their words. The sweep's step that sends
 * them is due.ts.
 *
 * **Mail and page say the same.** Whether a publish is unconfirmed is decided by `displayState`, the
 * function the editor's page shows the state with, over the same columns: the database lists the
 * publishes whose hour has passed with `api.publication_status`'s own columns (`api.editor_mail_due`).
 * So nothing is mailed that the page does not say, and nothing is claimed that the proof does not show.
 *
 * **Which states.** The first mail: the site has not confirmed the publish's own delivery, while the
 * system still tries (`trying`) or after it stopped (`gave_up`). The second: that same publish reads
 * „Birt á vef“. Neither is sent for a state that is final and no failure of that delivery: no site,
 * nothing checked for the type, an entry published before its site was connected, or content a later
 * release gave the entry (somebody else's change, and not this publish's outcome).
 */
export type PublishMailState = 'trying' | 'gave_up' | 'confirmed' | 'none';

export type PublishMailKind = 'publish_unconfirmed' | 'publish_resolved';

/**
 * What a publish's row says for its mails. Only of a committed publish that is the entry's newest
 * request: of anything else, nothing. The labels are `displayState`'s own, as the publishing controls
 * read them (editor/publish/controls.ts).
 */
export function publishMailState(row: PublicationStatusRow): PublishMailState {
  if (row.action !== 'publish' || row.status !== 'committed' || row.latest_request_id !== row.request_id) return 'none';
  const p = t.publish;
  const state = displayState(row);
  // What a later release gave the entry is read only once every site confirmed this publish's own delivery.
  const ownDeliveryConfirmed = row.release_status === 'delivered' && row.site_count > 0 && row.sites_live_ok === row.site_count;
  switch (state.label) {
    case p.live:
      return 'confirmed';
    case p.inProgress:
    case p.notConfirmedRetrying:
      return 'trying';
    case p.revalidated:
      // Pending on the sweep's proof of what a later release gave the entry: not this publish's delivery.
      return state.reconciling ? 'none' : 'trying';
    case p.deliveryFailed:
      return 'gave_up';
    case p.notConfirmed:
      return ownDeliveryConfirmed ? 'none' : 'gave_up';
    default:
      // No site, nothing checked, published before the site was connected: final, and no failed delivery.
      return 'none';
  }
}

/** Whether a listed mail is to be sent, given what the publish's row says now. */
export const mailIsDue = (kind: PublishMailKind, state: PublishMailState): boolean =>
  kind === 'publish_unconfirmed' ? state === 'trying' || state === 'gave_up' : state === 'confirmed';

const WHY = 'Þú færð þennan póst vegna þess að þú baðst um birtinguna.';

/**
 * The mail's words (approved by Einar, 2026-12-29). The first speaks of a publish that was asked for, never of one
 * that has happened: whether it has is what the site has not confirmed. It names the entry by the title that was
 * published (a single page by its label) and the site by the tenant's name, says what the site has or has not
 * confirmed and what the system does, and links to the entry in the CMS. Nothing of browsers, CDNs or search
 * engines, and no address, token or draft text.
 */
export function publishMail(kind: PublishMailKind, state: PublishMailState, claim: Pick<ClaimedMail, 'tenantSlug' | 'tenantName' | 'entry'>, origin: URL): EditorMail {
  if (claim.entry === null) throw new Error('a publish mail needs its entry');
  const title = nameInText(claim.tenantSlug, claim.entry);
  const action = { label: 'Opna færsluna', href: new URL(entryHref(claim.tenantSlug, claim.entry.type, { id: claim.entry.id }), origin).href };
  const content: MailContent =
    kind === 'publish_resolved'
      ? {
          subject: 'Vefurinn hefur staðfest birtinguna',
          eyebrow: 'Birting',
          paragraphs: [`Vefurinn ${claim.tenantName} hefur nú staðfest birtinguna á „${title}“. Þú þarft ekkert að gera.`],
          action,
          footer: [WHY, AUTOMATIC],
        }
      : {
          subject: 'Vefurinn hefur ekki staðfest birtinguna',
          eyebrow: 'Birting',
          paragraphs: [
            `Þú baðst um að birta „${title}“ á vefnum ${claim.tenantName}, en vefurinn hefur ekki enn staðfest að færslan hafi birst þar.`,
            state === 'gave_up'
              ? 'Kerfið reynir ekki aftur sjálfkrafa. Opnaðu færsluna í vefstjórninni til að sjá stöðuna.'
              : 'Kerfið reynir áfram sjálfkrafa. Þú getur fylgst með stöðunni á færslunni í vefstjórninni.',
          ],
          action,
          footer: [WHY, AUTOMATIC],
        };
  return { to: 'account', subject: content.subject, text: mailText(content), html: mailHtml(content) };
}
