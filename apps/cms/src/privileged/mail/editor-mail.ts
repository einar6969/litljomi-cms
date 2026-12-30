import 'server-only';
import { accountNameOf } from '@litljomi/cms-schema';
import { z } from 'zod';
import { t } from '@/i18n/is';
import type { SupabaseClient } from '@/lib/supabase/types';
import { alertEmailConfig, sendSmtp, type AlertEmailConfig, type SendEmail } from '../worker/alert-email';
import { alert } from '../worker/alerts';
import { callRpc } from '../worker/rpc';

/**
 * Editor mail (decision 113, point 3; architecture §4.4 and §4.6): the one way the CMS mails an editor about
 * the outcome of something they started themselves. Every such mail goes through `sendEditorMail`, and a
 * new one only adds a kind (the database's check, a claim and a composer).
 *
 *   1. **Claimed first** (`claimMail`, `claimHelpRequest`): the database records the mail before it is
 *      sent and gives it out once (cms.editor_mails, unique on kind, subject and account). It decides
 *      whom the mail is to, from the row the mail is about, and refuses unless the kind's switch is on,
 *      the tenant is active and that account is a member of it now.
 *   2. **The address is read from Auth at sending,** by the claim's account id, with the secret key. No
 *      caller passes an address, and none is stored or logged. An account that is gone, or whose address
 *      Auth has not confirmed, gets nothing.
 *   3. **Finished after** (`api.editor_mail_finish`): sent, or failed. A failure with attempts left is
 *      listed again by the sweep (publish-mail.ts); the last one raises the operator's alert
 *      (`editor_mail.failed`: ids and a code, never an address or a text).
 *
 * `sendEditorMail` never throws: a mail that fails must never fail what it reports. The record holds
 * no address, subject or text, and nothing here logs one.
 */
export type MailKind = 'publish_unconfirmed' | 'publish_resolved' | 'withdrawal_failed' | 'publication_failed' | 'preview_answer' | 'help_request' | 'help_receipt';

/** A mail the database has given out, and the attempt this is. */
export type MailClaim = { id: string; attempt: number; kind: MailKind; tenantId: string; userId: string };

/** What a claim says of the mail's subject, for its composer: all of it the database's own reading. */
export type ClaimedMail = MailClaim & {
  tenantSlug: string;
  tenantName: string;
  /** The entry of a publish, a set time or a shared preview, with its title; null for any other mail. */
  entry: { id: string; type: string; title: string | null } | null;
};

/** The claim's account as Auth has it now. */
export type MailAccount = { email: string; name: string | null };

/**
 * A mail as its composer writes it. `to`: the claim's own account, from the sender of mail to clients'
 * people; or Litljómi's help address, from the internal sender and with the account as Reply-To.
 */
export type EditorMail = { to: 'account' | 'litljomi'; subject: string; text: string; html?: string };

export type MailDeps = {
  /** The secret-key client. */
  db: SupabaseClient;
  now: () => number;
  /** Replaced in tests; by default the CMS's SMTP (worker/alert-email.ts). */
  send?: SendEmail;
  config?: () => AlertEmailConfig | null;
  raise?: (event: string, details: Record<string, unknown>) => Promise<void>;
};

/**
 * `sent`; `retry`: it failed and will be tried again by the sweep; `failed`: it failed for good.
 * `no_recipient`: the account is gone or its address unconfirmed. It is recorded and tried again as any
 * failure, but it is that account's own, and says nothing of whether another mail would go out.
 */
export type MailOutcome = 'sent' | 'retry' | 'failed' | 'no_recipient';

const at = (deps: Pick<MailDeps, 'now'>): string => new Date(deps.now()).toISOString();

/** Whether the CMS's SMTP is configured, completely: without it nothing is claimed, so nothing is used up. */
export function mailCanBeSent(config: () => AlertEmailConfig | null = alertEmailConfig): boolean {
  try {
    return config() !== null;
  } catch {
    return false;
  }
}

const claimed = z.object({
  result: z.literal('claimed'),
  id: z.uuid(),
  attempt: z.number().int(),
  tenant_id: z.uuid(),
  tenant_slug: z.string(),
  tenant_name: z.string(),
  user_id: z.uuid(),
  entry_id: z.uuid().optional(),
  entry_type: z.string().nullish(),
  entry_title: z.string().nullish(),
});
const claimRow = z.discriminatedUnion('result', [
  claimed,
  z.object({ result: z.enum(['duplicate', 'feature_off', 'tenant_inactive', 'not_member', 'superseded', 'no_first_mail', 'not_found']) }),
]);
const helpRow = z.discriminatedUnion('result', [
  z.object({ result: z.literal('claimed'), id: z.uuid(), subject_id: z.uuid(), attempt: z.number().int() }),
  z.object({ result: z.enum(['rate_limited', 'feature_off', 'tenant_inactive', 'not_found']) }),
]);

/**
 * Claims a mail whose recipient the data names: a publish's or a set withdrawal's (`subjectId`: the request), a shared
 * preview's (the answer) or a
 * receipt's (the request for help). Null when the database gives none out: already claimed, the switch
 * off, the tenant suspended, the account no longer a member, a newer request, or no such subject.
 */
export async function claimMail(deps: Pick<MailDeps, 'db' | 'now'>, kind: Exclude<MailKind, 'help_request'>, subjectId: string): Promise<ClaimedMail | null> {
  const row = claimRow.parse(await callRpc(deps.db, 'editor_mail_claim', { p_kind: kind, p_subject_id: subjectId, p_now: at(deps) }));
  if (row.result !== 'claimed') return null;
  return {
    id: row.id,
    attempt: row.attempt,
    kind,
    tenantId: row.tenant_id,
    userId: row.user_id,
    tenantSlug: row.tenant_slug,
    tenantName: row.tenant_name,
    entry: row.entry_id === undefined || !row.entry_type ? null : { id: row.entry_id, type: row.entry_type, title: row.entry_title ?? null },
  };
}

export type HelpClaim = { result: 'claimed'; claim: MailClaim; requestId: string } | { result: 'rate_limited' | 'feature_off' | 'tenant_inactive' | 'not_found' };

/** Claims a new request for help for `actor`, whose session the caller has verified, within the limits. */
export async function claimHelpRequest(db: SupabaseClient, tenantId: string, actor: string): Promise<HelpClaim> {
  const row = helpRow.parse(await callRpc(db, 'editor_mail_claim_help', { p_tenant_id: tenantId, p_actor: actor }));
  if (row.result !== 'claimed') return { result: row.result };
  return { result: 'claimed', requestId: row.subject_id, claim: { id: row.id, attempt: row.attempt, kind: 'help_request', tenantId, userId: actor } };
}

/** The account with this id, if Auth has it with an address it has confirmed. */
async function accountOf(db: SupabaseClient, userId: string): Promise<MailAccount | null> {
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error) {
    if (error.status === 404) return null;
    throw new MailFailure(`auth_${typeof error.status === 'number' ? error.status : 'error'}`);
  }
  const { email, email_confirmed_at, user_metadata } = data.user;
  if (!email || !email_confirmed_at) return null;
  return { email: email.toLowerCase(), name: accountNameOf(user_metadata) };
}

/** A failure by its code alone. */
class MailFailure extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'MailFailure';
    this.code = code;
  }
}

/** What failed, as a short code: ours, or the mail library's (`ECONNECTION`, `EAUTH`, `ETIMEDOUT`…). Never a message, which can quote an address. */
function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Za-z0-9_]{1,30}$/.test(code) ? code : 'unknown';
}

/**
 * Sends one claimed mail and records how it went. The composer gets the account as Auth has it now and
 * writes the mail; where it goes is decided here, from the claim, never by the composer or its caller.
 */
export async function sendEditorMail(deps: MailDeps, claim: MailClaim, compose: (account: MailAccount) => EditorMail): Promise<MailOutcome> {
  let sent = false;
  let code = 'unknown';
  try {
    const config = (deps.config ?? alertEmailConfig)();
    if (config === null) throw new MailFailure('not_configured');
    const account = await accountOf(deps.db, claim.userId);
    if (account === null) throw new MailFailure('no_recipient');
    const mail = compose(account);
    const envelope: AlertEmailConfig =
      mail.to === 'litljomi'
        ? { ...config, to: [t.app.helpEmail] }
        : { ...config, from: process.env.CMS_NOTIFY_EMAIL_FROM?.trim() || config.from, to: [account.email] };
    await (deps.send ?? sendSmtp)(envelope, {
      subject: mail.subject,
      text: mail.text,
      ...(mail.html === undefined ? {} : { html: mail.html }),
      ...(mail.to === 'litljomi' ? { replyTo: account.email } : {}),
    });
    sent = true;
  } catch (error) {
    code = codeOf(error);
    console.error(`[editor-mail] ${claim.kind} ${claim.id} was not sent:`, code);
  }
  let outcome: MailOutcome = sent ? 'sent' : 'failed';
  let final = false;
  try {
    const recorded = await callRpc<string>(deps.db, 'editor_mail_finish', { p_id: claim.id, p_attempt: claim.attempt, p_sent: sent, p_now: at(deps) });
    if (recorded === 'retry') outcome = 'retry';
    final = recorded === 'failed';
  } catch (error) {
    // The row stays `sending`, and is then never claimed again: at most once.
    console.error(`[editor-mail] the sending of ${claim.kind} ${claim.id} could not be recorded:`, codeOf(error));
  }
  if (final) {
    // alert() never rejects; a replacement might.
    await (deps.raise ?? alert)('editor_mail.failed', { tenantId: claim.tenantId, mailId: claim.id, kind: claim.kind, code, attempts: claim.attempt }).catch(() => undefined);
  }
  return !sent && code === 'no_recipient' ? 'no_recipient' : outcome;
}
