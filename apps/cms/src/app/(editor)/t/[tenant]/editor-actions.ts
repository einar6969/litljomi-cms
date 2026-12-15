'use server';

import { z } from 'zod';
import { cancelInvitationAsEditor, inviteAsEditor, type CancelAnswer, type InviteAnswer } from '@/privileged/editors/editors-route';

// Who edits the tenant (decision 94). Every export here is an endpoint any signed-in user can call
// with any arguments. Each action validates its arguments; who may do it is decided in
// privileged/editors, with the visitor's own session first. Raw errors never reach the browser.

const tenantSlug = z.string().max(100);
// The form cms.invitations keeps (20261215120000_editor_invitations): lowercase ASCII.
const address = z
  .string()
  .max(400)
  .transform((value) => value.trim().toLowerCase())
  .pipe(z.string().max(254).regex(/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/));

export type InviteActionResult = InviteAnswer | { ok: false; code: 'invalid' };
export type CancelActionResult = CancelAnswer;

/** Invites an address to the tenant, or sends its open invitation again. */
export async function inviteEditorAction(tenant: string, email: string): Promise<InviteActionResult> {
  const slug = tenantSlug.safeParse(tenant);
  const to = address.safeParse(email);
  if (!slug.success) return { ok: false, code: 'error' };
  if (!to.success) return { ok: false, code: 'invalid' };
  try {
    return await inviteAsEditor(slug.data, to.data);
  } catch (error) {
    return failed('inviting', error);
  }
}

/** Cancels an open invitation of the tenant; never a membership. */
export async function cancelInvitationAction(tenant: string, invitationId: string): Promise<CancelActionResult> {
  const slug = tenantSlug.safeParse(tenant);
  const id = z.uuid().safeParse(invitationId);
  if (!slug.success || !id.success) return { ok: false, code: 'error' };
  try {
    return await cancelInvitationAsEditor(slug.data, id.data);
  } catch (error) {
    return failed('cancelling an invitation', error);
  }
}

/** Our own errors hold a function's name and a code, never an address. */
function failed(what: string, error: unknown): { ok: false; code: 'error' } {
  console.error(`[editors] ${what} failed:`, error instanceof Error ? error.message.slice(0, 200) : 'unknown error');
  return { ok: false, code: 'error' };
}
