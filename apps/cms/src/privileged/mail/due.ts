import 'server-only';
import { z } from 'zod';
import type { PublicationStatusRow } from '@/editor/publish/status';
import { publicOrigin } from '@/lib/public-origin';
import type { SupabaseClient } from '@/lib/supabase/types';
import { failureCodeOf } from '../worker/failure-code';
import { isMissingFunction } from '../worker/proofs';
import { callRpc } from '../worker/rpc';
import { claimMail, mailCanBeSent, sendEditorMail, type MailDeps, type MailOutcome } from './editor-mail';
import { answerMail } from './answer-mail';
import { helpReceiptMail } from './help-mail';
import { mailIsDue, publishMail, publishMailState, type PublishMailKind } from './publish-mail';
import { publicationMail } from './publication-mail';
import { withdrawalMail } from './withdrawal-mail';

/** Mails the step sends in one sweep at most; it also stops at the first the mail service does not take. */
export const MAILS_PER_SWEEP = 5;
/** Publishes the database lists for one sweep at most, and receipts. */
export const MAILS_LISTED = 20;
/**
 * No mail is begun when the run has less than this left. One stall ends a sending after about 25 s, and
 * the alert about a mail given up on can stall as long again (SMTP_TIMEOUTS, worker/alert-email.ts); the
 * rest is for reading the address and recording the outcome. It is no upper bound: the socket's timeout
 * counts silence, so a server that answers every command slowly can take longer. A run cut off in a
 * sending leaves its row `sending`, which is never given out again: at most once holds either way.
 */
export const MAIL_MARGIN_MS = 60_000;

/**
 * A listed publish: the mail it is listed for, and `api.publication_status`'s columns, which
 * `displayState` reads. A column that type gains is asked for here too, or this does not compile; one
 * the database does not answer with fails the step rather than being read as something else.
 */
const publishRow = z.object({
  mail: z.enum(['publish_unconfirmed', 'publish_resolved']),
  request_id: z.uuid(),
  tenant_id: z.uuid(),
  entry_id: z.uuid(),
  action: z.enum(['publish', 'unpublish', 'redeliver']),
  status: z.enum(['pending', 'validating', 'committed', 'failed_validation', 'superseded', 'rejected', 'failed']),
  error: z.unknown(),
  requested_at: z.string(),
  release_number: z.number().int().nullable(),
  release_status: z.enum(['building', 'delivered', 'failed']).nullable(),
  omitted: z.boolean(),
  missing_assets: z.array(z.string()).nullable(),
  site_count: z.number().int(),
  sites_notified: z.number().int(),
  sites_live_ok: z.number().int(),
  sites_not_confirmed: z.number().int(),
  retries_exhausted: z.boolean(),
  live_retrying: z.boolean(),
  latest_request_id: z.uuid(),
  latest_action: z.enum(['publish', 'unpublish', 'redeliver']),
  nothing_checked: z.boolean(),
  sites_check_pending: z.number().int(),
  sites_check_unconfirmed: z.number().int(),
  content_requested_at: z.string().nullable(),
  content_proof: z.enum(['pending', 'unconfirmed']).nullable(),
}) satisfies z.ZodType<Required<PublicationStatusRow> & { mail: PublishMailKind }>;

const dueRows = z.object({
  publishes: z.array(publishRow),
  receipts: z.array(z.object({ subject_id: z.uuid() })),
});

/** Withdrawals an editor had set a time for, that did not go through (decision 113.1). */
const publicationRows = z.array(z.object({ request_id: z.uuid() }));
/** Answers to a shared preview, for the person who made its link (§7.5). */
const answerRows = z.array(z.object({ answer_id: z.uuid() }));
const withdrawalRows = z.array(z.object({ request_id: z.uuid(), outcome: z.enum(['failed', 'unconfirmed']) }));

export type DueMailOptions = Partial<Pick<MailDeps, 'now' | 'send' | 'config' | 'raise'>> & { runDeadline?: number };

/**
 * The sweep's mail step (decision 113, point 3; architecture §8.4): sends the publish mails that are due
 * (publish-mail.ts), those about a withdrawal set in advance that did not go through (withdrawal-mail.ts),
 * or a publication (publication-mail.ts), those about an answer to a shared preview (answer-mail.ts),
 * and tries again the mails whose sending failed, the receipts of requests for help
 * among them. **Never throws,** and nothing here is a failed step of the sweep: a failure is logged, and a
 * mail given up on raises its own alert (editor-mail.ts).
 *
 * It does nothing without the CMS's SMTP or its own address (`CMS_PUBLIC_URL`, for the link), and that
 * before any mail is claimed, so that none is used up by a deployment that could not send it. The
 * database lists no publish and no receipt for a tenant whose switch is off, and claims nothing there.
 *
 * What the database lists is what is due, with the tenants in turn, and it is sent in that order: one
 * tenant's many mails never keep another's waiting until they are done.
 *
 * Bounded: at most MAILS_PER_SWEEP mails, one at a time, none begun with less than MAIL_MARGIN_MS left of
 * the run, and it stops at the first the mail service does not take (it is in trouble, and the next sweep
 * is a minute away). A mail that has nobody to go to says nothing of the service: it counts, and the step
 * goes on. Idempotent: every mail is claimed in the database first, once. Late is safe: what a publish's state means is read when the step runs.
 */
export async function sendDueMails(db: SupabaseClient, options: DueMailOptions = {}): Promise<void> {
  const goOn = (outcome: MailOutcome) => outcome === 'sent' || outcome === 'no_recipient';
  const outOfTime = () => options.runDeadline !== undefined && options.runDeadline - Date.now() < MAIL_MARGIN_MS;
  try {
    if (outOfTime()) {
      console.info('[editor-mail] skipped, no time left in this run');
      return;
    }
    if (!mailCanBeSent(options.config)) return;
    const origin = publicOrigin();
    if (origin === null) {
      console.warn('[editor-mail] skipped, CMS_PUBLIC_URL is not set');
      return;
    }
    const deps: MailDeps = { db, now: options.now ?? Date.now, send: options.send, config: options.config, raise: options.raise };
    const due = dueRows.parse(await callRpc(db, 'editor_mail_due', { p_now: new Date(deps.now()).toISOString(), p_limit: MAILS_LISTED }));
    let tried = 0;
    for (const row of due.publishes) {
      if (tried >= MAILS_PER_SWEEP || outOfTime()) return;
      const state = publishMailState(row);
      if (!mailIsDue(row.mail, state)) continue;
      const claim = await claimMail(deps, row.mail, row.request_id);
      if (claim === null) continue;
      tried += 1;
      if (!goOn(await sendEditorMail(deps, claim, () => publishMail(row.mail, state, claim, origin)))) return;
    }
    for (const { subject_id } of due.receipts) {
      if (tried >= MAILS_PER_SWEEP || outOfTime()) return;
      const claim = await claimMail(deps, 'help_receipt', subject_id);
      if (claim === null) continue;
      tried += 1;
      if (!goOn(await sendEditorMail(deps, claim, () => helpReceiptMail(claim.tenantName)))) return;
    }
    if (tried >= MAILS_PER_SWEEP || outOfTime()) return;
    const withdrawals = withdrawalRows.parse(await callRpc(db, 'editor_mail_withdrawals_due', { p_now: new Date(deps.now()).toISOString(), p_limit: MAILS_LISTED }));
    for (const { request_id, outcome } of withdrawals) {
      if (tried >= MAILS_PER_SWEEP || outOfTime()) return;
      const claim = await claimMail(deps, 'withdrawal_failed', request_id);
      if (claim === null) continue;
      tried += 1;
      if (!goOn(await sendEditorMail(deps, claim, () => withdrawalMail(outcome, claim, origin)))) return;
    }
    if (tried >= MAILS_PER_SWEEP || outOfTime()) return;
    const publications = publicationRows.parse(await callRpc(db, 'editor_mail_publications_due', { p_now: new Date(deps.now()).toISOString(), p_limit: MAILS_LISTED }));
    for (const { request_id } of publications) {
      if (tried >= MAILS_PER_SWEEP || outOfTime()) return;
      const claim = await claimMail(deps, 'publication_failed', request_id);
      if (claim === null) continue;
      tried += 1;
      if (!goOn(await sendEditorMail(deps, claim, () => publicationMail(claim, origin)))) return;
    }
    if (tried >= MAILS_PER_SWEEP || outOfTime()) return;
    const answers = answerRows.parse(await callRpc(db, 'editor_mail_answers_due', { p_now: new Date(deps.now()).toISOString(), p_limit: MAILS_LISTED }));
    for (const { answer_id } of answers) {
      if (tried >= MAILS_PER_SWEEP || outOfTime()) return;
      const claim = await claimMail(deps, 'preview_answer', answer_id);
      if (claim === null) continue;
      tried += 1;
      if (!goOn(await sendEditorMail(deps, claim, () => answerMail(claim, origin)))) return;
    }
  } catch (error) {
    if (isMissingFunction(error)) console.warn('[editor-mail] skipped, the database lacks a function it reads');
    else console.error('[editor-mail] the step failed:', error instanceof Error ? error.name : 'unknown error', failureCodeOf(error));
  }
}
