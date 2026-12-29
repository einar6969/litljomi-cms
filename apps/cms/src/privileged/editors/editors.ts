import 'server-only';
import { accountNameOf, isOperatorAccount } from '@litljomi/cms-schema';
import { z } from 'zod';
import type { Editor, EditorList } from '@/account/editors';
import { HISTORY_PAGE, type HistoryCursor, type HistoryPage } from '@/editor/history';
import type { Publisher } from '@/editor/revisions';
import type { SupabaseClient } from '@/lib/supabase/types';
import { isActive, resolveTenant } from '@/lib/tenant';
import { acceptedMail, invitationMail, type SendMail } from './mail';

/**
 * A tenant's editors and invitations (decision 94; architecture §4.4): what an editor may see and do
 * about who edits their tenant, and what an invited person accepts. All of it needs the secret key:
 * names and addresses are in Auth, and the invitation functions are `service_role`'s. An editor
 * reaches it only through this code, as permanent deletion does (privileged/trash):
 *
 *   1. the session is verified with Supabase Auth (`getUser`, never the cookie's own claims);
 *   2. the tenant is resolved from its slug with the editor's own session, so RLS decides: one the
 *      editor is not a member of reads as nothing;
 *   3. only then is the secret-key client created (`admin`, a factory), and the `api.invitation_*`
 *      function called with the verified user as `p_actor`. It checks the membership again.
 *
 * An invited person has no tenant yet: they are the account and address Auth has verified, and the
 * function gives them only an invitation to that address.
 *
 * Addresses are never logged: errors carry the function's name and the code alone.
 */
export type EditorDeps = {
  /** The visitor's client: the publishable key and their session. */
  editor: SupabaseClient;
  /** Creates the secret-key client (`createAdminClient`), called only after the checks pass. */
  admin: () => SupabaseClient;
  /** Sends one email over the CMS's own SMTP (mail.ts); throws when it can't. */
  send: SendMail;
  /** Whether that SMTP is configured (mail.ts). */
  canSend: () => boolean;
};

type Failure = 'auth' | 'error';
export type ListAnswer = ({ ok: true } & EditorList) | { ok: false; code: Failure };
export type PublishersAnswer = { ok: true; publishers: Publisher[]; savedBy: string | null; draftVersion: number | null } | { ok: false; code: Failure };
/** One editor of the tenant as the start page names them: never an address. `litljomi`: marked as Litljómi's, whose name is not given. */
export type Person = { id: string; name: string | null; litljomi: boolean };
export type PeopleAnswer = { ok: true; you: string; people: Person[]; invitations: number } | { ok: false; code: Failure };
export type InviteResult = 'sent' | 'send_failed' | 'already_editor' | 'revoked' | 'rate_limited';
export type InviteAnswer = { ok: true; result: InviteResult } | { ok: false; code: Failure };
export type CancelAnswer = { ok: true; result: 'cancelled' | 'accepted' } | { ok: false; code: Failure };
export type PendingInvitation = { id: string; tenantName: string };
export type Acceptance = { tenantName: string; invitedBy: string; acceptedAt: string; editor: Editor };
export type AcceptAnswer = { result: 'accepted'; slug: string; acceptance: Acceptance } | { result: 'already_member'; slug: string } | { result: 'not_found' } | { result: 'auth' };

const listRow = z.object({
  members: z.array(z.uuid()),
  invitations: z.array(z.object({ id: z.uuid(), email: z.string(), requested_at: z.string(), delivery: z.enum(['sending', 'sent', 'failed']), expired: z.boolean() })),
  revoked: z.array(z.uuid()),
});
const createRow = z.discriminatedUnion('result', [
  z.object({ result: z.literal('created'), id: z.uuid(), attempt: z.number().int() }),
  z.object({ result: z.enum(['revoked', 'rate_limited', 'tenant_inactive', 'not_found']) }),
]);
const pendingRows = z.array(z.object({ id: z.uuid(), tenant_name: z.string() }));
const acceptRow = z.discriminatedUnion('result', [
  z.object({ result: z.literal('accepted'), tenant_slug: z.string(), tenant_name: z.string(), invited_by: z.uuid(), accepted_at: z.string() }),
  z.object({ result: z.literal('already_member'), tenant_slug: z.string() }),
  z.object({ result: z.literal('not_found') }),
]);

async function rpc<T>(admin: SupabaseClient, fn: string, args: Record<string, unknown>, shape: z.ZodType<T>): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code}`);
  return shape.parse(data);
}

/** The signed-in account as Auth verifies it, with an address Auth has confirmed; else null. */
async function verified(client: SupabaseClient): Promise<Editor | null> {
  try {
    const { data, error } = await client.auth.getUser();
    const user = error ? null : data.user;
    if (!user?.email || !user.email_confirmed_at) return null;
    return { id: user.id, email: user.email.toLowerCase(), name: accountNameOf(user.user_metadata) };
  } catch {
    return null;
  }
}

/** The editor and their active tenant, both checked with their own session; else why not. A request for help asks the same (privileged/mail/help.ts). */
export async function editorOf(deps: Pick<EditorDeps, 'editor'>, slug: string): Promise<{ userId: string; tenantId: string; tenantName: string } | Failure> {
  const user = await verified(deps.editor);
  if (user === null) return 'auth';
  const tenant = await resolveTenant(deps.editor, slug);
  return tenant !== null && isActive(tenant) ? { userId: user.id, tenantId: tenant.id, tenantName: tenant.name } : 'error';
}

/** The accounts with these ids, in their order; one that is deleted is left out. `hidden`: marked as Litljómi's. */
async function accounts(admin: SupabaseClient, ids: readonly string[]): Promise<(Editor & { hidden: boolean })[]> {
  const found = await Promise.all(
    ids.map(async (id) => {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error) {
        if (error.status === 404) return null;
        throw new Error(`getUserById: ${error.code ?? error.status}`);
      }
      const { email, user_metadata, app_metadata } = data.user;
      return { id, email: (email ?? '').toLowerCase(), name: accountNameOf(user_metadata), hidden: isOperatorAccount(app_metadata) };
    }),
  );
  return found.filter((account) => account !== null);
}

const listOf = (admin: SupabaseClient, tenantId: string, actor: string) =>
  rpc(admin, 'invitation_list', { p_tenant_id: tenantId, p_actor: actor }, listRow.nullable());

/**
 * The tenant's editors, without the accounts an operator has marked as Litljómi's (display only: they
 * edit, invite and are audited like any other), and its open invitations.
 */
export async function listEditors(deps: EditorDeps, slug: string): Promise<ListAnswer> {
  const actor = await editorOf(deps, slug);
  if (typeof actor === 'string') return { ok: false, code: actor };
  const admin = deps.admin();
  const list = await listOf(admin, actor.tenantId, actor.userId);
  if (list === null) return { ok: false, code: 'error' };
  const members = await accounts(admin, list.members);
  return {
    ok: true,
    editors: members.filter((m) => !m.hidden).map(({ id, email, name }) => ({ id, email, name })),
    invitations: list.invitations.map((i) => ({ id: i.id, email: i.email, requestedAt: i.requested_at, state: i.expired ? 'expired' : i.delivery })),
  };
}

/**
 * Who published an entry and who withdrew it, for one page of its history, and who last saved its
 * draft (decisions 95 and 111): only the accounts that `api.entry_history` names for this entry in
 * this tenant, read with the editor's own session, so the caller names an entry and a place in its
 * history, never an account. Whoever no longer edits the tenant is left out, deleted accounts
 * included, and so is the reader: the panel has words for both. An account marked as Litljómi's is
 * said to be that and no more, and only for a publication or a withdrawal: `savedBy` is null for it,
 * as for the reader and for someone who cannot be named, so the answer doesn't tell which; `draftVersion` is
 * the draft it speaks of. No address is returned.
 */
export async function historyPublishers(deps: Pick<EditorDeps, 'editor' | 'admin'>, slug: string, entryId: string, before: HistoryCursor | null = null): Promise<PublishersAnswer> {
  const actor = await editorOf(deps, slug);
  if (typeof actor === 'string') return { ok: false, code: actor };
  const { data, error } = await deps.editor.rpc('entry_history', {
    p_tenant_id: actor.tenantId,
    p_entry_id: entryId,
    p_before_at: before?.at ?? null,
    p_before_id: before?.id ?? null,
    p_limit: HISTORY_PAGE,
  });
  if (error) throw new Error(`entry_history: ${error.code}`);
  const page = data as Pick<HistoryPage, 'items' | 'draft'> | null;
  const others = new Set((page?.items ?? []).map((item) => item.actor));
  others.delete(actor.userId);
  const saver = page?.draft?.saved_by && page.draft.saved_by !== actor.userId ? page.draft.saved_by : null;
  const draftVersion = page?.draft?.version ?? null;
  if (others.size === 0 && saver === null) return { ok: true, publishers: [], savedBy: null, draftVersion };
  const admin = deps.admin();
  const list = await listOf(admin, actor.tenantId, actor.userId);
  if (list === null) return { ok: false, code: 'error' };
  const found = await accounts(admin, list.members.filter((id) => others.has(id) || id === saver));
  return {
    ok: true,
    publishers: found.filter(({ id }) => others.has(id)).map(({ id, name, hidden }) => ({ id, name: hidden ? null : name, litljomi: hidden })),
    savedBy: found.find(({ id, hidden }) => id === saver && !hidden)?.name ?? null,
    draftVersion,
  };
}

/**
 * Who edits the tenant now, for the start page's timeline and its „Ritstjórar“ (Einar, 2026-12-18):
 * the members `api.invitation_list` names, each by name only, and how many invitations wait. The
 * checks come first, as everywhere here: the session verified with Auth, the tenant resolved with the
 * editor's own session and active (`editorOf`); only then is the secret-key client created. A name
 * the timeline needs that is not here (someone who no longer edits the tenant) is the caller's to
 * word, never looked up. No address is returned, an invitation's neither.
 */
export async function tenantPeople(deps: Pick<EditorDeps, 'editor' | 'admin'>, slug: string): Promise<PeopleAnswer> {
  const actor = await editorOf(deps, slug);
  if (typeof actor === 'string') return { ok: false, code: actor };
  const admin = deps.admin();
  const list = await listOf(admin, actor.tenantId, actor.userId);
  if (list === null) return { ok: false, code: 'error' };
  const found = await accounts(admin, list.members);
  return {
    ok: true,
    you: actor.userId,
    people: found.map(({ id, name, hidden }) => ({ id, name: hidden ? null : name, litljomi: hidden })),
    invitations: list.invitations.filter((i) => !i.expired).length,
  };
}

// What Auth answers for an address whose account is confirmed: it sends such an account no invitation.
const HAS_ACCOUNT = new Set(['email_exists', 'user_already_exists']);

/**
 * Invites `email` (validated and lowercase) to the tenant, or sends an open invitation again. The
 * database decides and records it first (`api.invitation_create`: the limit, a revoked address), so a
 * mail never goes out for an invitation that isn't there. Two things only Auth knows are checked
 * before: whether the address is an editor's of this tenant, and whether it is now the address of an
 * account whose editing of it was ended.
 *
 * Auth sends a new account its invitation mail; an account that exists gets the CMS's own mail. The
 * answer is the same for both, so the inviter doesn't learn which it was.
 */
export async function inviteEditor(deps: EditorDeps, slug: string, email: string): Promise<InviteAnswer> {
  const actor = await editorOf(deps, slug);
  if (typeof actor === 'string') return { ok: false, code: actor };
  // Without the CMS's own SMTP only an address with no account could be mailed, and the answer would say
  // which it was: so nobody is invited until it is configured.
  if (!deps.canSend()) {
    console.error('[editors] no invitation was made: the CMS_ALERT_SMTP_* settings are missing or incomplete');
    return { ok: false, code: 'error' };
  }
  const admin = deps.admin();
  const list = await listOf(admin, actor.tenantId, actor.userId);
  if (list === null) return { ok: false, code: 'error' };
  const [members, revoked] = await Promise.all([accounts(admin, list.members), accounts(admin, list.revoked)]);
  if (members.some((m) => m.email === email)) return { ok: true, result: 'already_editor' };
  if (revoked.some((r) => r.email === email)) return { ok: true, result: 'revoked' };

  const created = await rpc(admin, 'invitation_create', { p_tenant_id: actor.tenantId, p_email: email, p_actor: actor.userId }, createRow);
  if (created.result === 'revoked' || created.result === 'rate_limited') return { ok: true, result: created.result };
  if (created.result !== 'created') return { ok: false, code: 'error' };

  const sent = await sendInvitation(deps, admin, email, actor.tenantName);
  const { error } = await admin.rpc('invitation_delivery', { p_invitation_id: created.id, p_attempt: created.attempt, p_sent: sent });
  // The list then shows the mail as not sent after a minute, which errs on the side of sending again.
  if (error) console.error('[editors] invitation_delivery failed:', error.code);
  return { ok: true, result: sent ? 'sent' : 'send_failed' };
}

/** Whether the mail server took the mail. A failure is logged by its code, never with the address. */
async function sendInvitation(deps: EditorDeps, admin: SupabaseClient, email: string, tenantName: string): Promise<boolean> {
  try {
    const { error } = await admin.auth.admin.inviteUserByEmail(email);
    if (!error) return true;
    if (error.code === undefined || !HAS_ACCOUNT.has(error.code)) {
      console.error('[editors] Auth did not send the invitation:', error.status, error.code);
      return false;
    }
    await deps.send(invitationMail(email, tenantName));
    return true;
  } catch (error) {
    logFailure('sending the invitation failed', error);
    return false;
  }
}

/** Cancels an open invitation of the tenant. One that was accepted first stays so: a membership is never touched. */
export async function cancelInvitation(deps: EditorDeps, slug: string, invitationId: string): Promise<CancelAnswer> {
  const actor = await editorOf(deps, slug);
  if (typeof actor === 'string') return { ok: false, code: actor };
  const result = await rpc(
    deps.admin(),
    'invitation_cancel',
    { p_tenant_id: actor.tenantId, p_invitation_id: invitationId, p_actor: actor.userId },
    z.enum(['cancelled', 'accepted', 'not_found']),
  );
  return result === 'not_found' ? { ok: false, code: 'error' } : { ok: true, result };
}

/** The invitations that wait for the signed-in account, by the tenant's name. */
export async function pendingInvitations(deps: EditorDeps): Promise<PendingInvitation[]> {
  const user = await verified(deps.editor);
  if (user === null) return [];
  const rows = await rpc(deps.admin(), 'invitation_pending', { p_user_id: user.id, p_email: user.email }, pendingRows);
  return rows.map((row) => ({ id: row.id, tenantName: row.tenant_name }));
}

/** Accepts one invitation for the signed-in account: the membership of that tenant, and no other, is made by the database. */
export async function acceptInvitation(deps: EditorDeps, invitationId: string): Promise<AcceptAnswer> {
  const user = await verified(deps.editor);
  if (user === null) return { result: 'auth' };
  const row = await rpc(deps.admin(), 'invitation_accept', { p_invitation_id: invitationId, p_user_id: user.id, p_email: user.email }, acceptRow);
  if (row.result === 'not_found') return { result: 'not_found' };
  if (row.result === 'already_member') return { result: 'already_member', slug: row.tenant_slug };
  return {
    result: 'accepted',
    slug: row.tenant_slug,
    acceptance: { tenantName: row.tenant_name, invitedBy: row.invited_by, acceptedAt: row.accepted_at, editor: user },
  };
}

/**
 * Tells the platform admin of a membership an invitation gave (Einar, 2026-12-15): once, since the
 * database says `accepted` once. It never throws: the membership stands whatever becomes of the mail,
 * and the audit log has the event either way.
 */
export async function notifyAccepted(deps: EditorDeps, acceptance: Acceptance): Promise<void> {
  try {
    const [inviter] = await accounts(deps.admin(), [acceptance.invitedBy]).catch(() => []);
    await deps.send(acceptedMail(acceptance, inviter ?? null));
  } catch (error) {
    logFailure('the notice of an accepted invitation was not sent', error);
  }
}

function logFailure(what: string, error: unknown): void {
  const code = (error as { code?: unknown } | null)?.code;
  console.error(`[editors] ${what}:`, error instanceof Error ? error.name : 'unknown error', typeof code === 'string' ? code : '');
}
