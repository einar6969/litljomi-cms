import 'server-only';
import { z } from 'zod';
import type { PublicationStatusRow } from '@/editor/publish/status';
import { publicOrigin } from '@/lib/public-origin';
import type { SupabaseClient } from '@/lib/supabase/types';
import { failureCodeOf } from '../worker/failure-code';
import { isMissingFunction } from '../worker/proofs';
import { callRpc } from '../worker/rpc';
import { claimMail, mailCanBeSent, sendEditorMail, type MailDeps } from './editor-mail';
import { helpReceiptMail } from './help-mail';
import { mailIsDue, publishMail, publishMailState } from './publish-mail';

/** Mails the step sends in one sweep at most; it also stops at the first that is not sent. */
export const MAILS_PER_SWEEP = 5;
/** Mails of each kind the database lists for one sweep. */
export const MAILS_LISTED = 20;
/** The step is skipped when the run has less than this left: one mail that times out takes about 25 s. */
export const MAIL_MARGIN_MS = 40_000;

const dueRows = z.object({
  publishes: z.array(z.looseObject({ mail: z.enum(['publish_unconfirmed', 'publish_resolved']), request_id: z.uuid() })),
  receipts: z.array(z.object({ subject_id: z.uuid() })),
});

export type DueMailOptions = Partial<Pick<MailDeps, 'now' | 'send' | 'config' | 'raise'>> & { runDeadline?: number };

/**
 * The sweep's mail step (decision 113, point 3; architecture §8.4): sends the publish mails that are due
 * (publish-mail.ts), and tries again the mails whose sending failed, the receipts of requests for help
 * among them. **Never throws,** and nothing here is a failed step of the sweep: a failure is logged, and a
 * mail given up on raises its own alert (editor-mail.ts).
 *
 * It does nothing without the CMS's SMTP or its own address (`CMS_PUBLIC_URL`, for the link), and that
 * before any mail is claimed, so that none is used up by a deployment that could not send it. The
 * database lists nothing for a tenant whose switch is off, and claims nothing there.
 *
 * Bounded: at most MAILS_PER_SWEEP mails, one at a time, and it stops at the first that is not sent (the
 * mail server is in trouble, and the next sweep is a minute away). Idempotent: every mail is claimed in
 * the database first, once. Late is safe: what a publish's state means is read when the step runs.
 */
export async function sendDueMails(db: SupabaseClient, options: DueMailOptions = {}): Promise<void> {
  try {
    if (options.runDeadline !== undefined && options.runDeadline - Date.now() < MAIL_MARGIN_MS) {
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
      if (tried >= MAILS_PER_SWEEP) return;
      const state = publishMailState(row as unknown as PublicationStatusRow);
      if (!mailIsDue(row.mail, state)) continue;
      const claim = await claimMail(deps, row.mail, row.request_id);
      if (claim === null) continue;
      tried += 1;
      if ((await sendEditorMail(deps, claim, () => publishMail(row.mail, state, claim, origin))) !== 'sent') return;
    }
    for (const { subject_id } of due.receipts) {
      if (tried >= MAILS_PER_SWEEP) return;
      const claim = await claimMail(deps, 'help_receipt', subject_id);
      if (claim === null) continue;
      tried += 1;
      if ((await sendEditorMail(deps, claim, () => helpReceiptMail(claim.tenantName))) !== 'sent') return;
    }
  } catch (error) {
    if (isMissingFunction(error)) console.warn('[editor-mail] skipped, the database has no api.editor_mail_due yet');
    else console.error('[editor-mail] the step failed:', error instanceof Error ? error.name : 'unknown error', failureCodeOf(error));
  }
}
