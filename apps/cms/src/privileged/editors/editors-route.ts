import 'server-only';
import { after } from 'next/server';
import { createEditorClient } from '@/lib/supabase/server';
import { createAdminClient } from '../admin-client';
import { acceptInvitation, cancelInvitation, historyPublishers, inviteEditor, listEditors, notifyAccepted, pendingInvitations, type AcceptAnswer, type CancelAnswer, type EditorDeps, type InviteAnswer, type ListAnswer, type PendingInvitation, type PublishersAnswer } from './editors';
import { mailIsConfigured, sendMail } from './mail';

export type { CancelAnswer, InviteAnswer, InviteResult, ListAnswer, PendingInvitation, PublishersAnswer } from './editors';

/**
 * The entry for the pages and actions that show and change who edits a tenant, for the route that
 * names a history's publishers, and for the invited person's page: the visitor's client from the request cookies, and the secret-key client as a
 * factory that is called only once the checks in editors.ts have passed. eslint.config.mjs names
 * the files that may import it.
 */
const deps = async (): Promise<EditorDeps> => ({ editor: await createEditorClient(), admin: createAdminClient, send: sendMail, canSend: mailIsConfigured });

export const listEditorsAsEditor = async (slug: string): Promise<ListAnswer> => listEditors(await deps(), slug);
export const historyPublishersAsEditor = async (slug: string, entryId: string): Promise<PublishersAnswer> => historyPublishers(await deps(), slug, entryId);
export const inviteAsEditor = async (slug: string, email: string): Promise<InviteAnswer> => inviteEditor(await deps(), slug, email);
export const cancelInvitationAsEditor = async (slug: string, id: string): Promise<CancelAnswer> => cancelInvitation(await deps(), slug, id);
export const pendingInvitationsOfVisitor = async (): Promise<PendingInvitation[]> => pendingInvitations(await deps());

/** Accepts, and tells the platform admin after the response, so neither waits for the other. */
export async function acceptInvitationAsVisitor(id: string): Promise<AcceptAnswer> {
  const d = await deps();
  const answer = await acceptInvitation(d, id);
  if (answer.result === 'accepted') after(() => notifyAccepted(d, answer.acceptance));
  return answer;
}
