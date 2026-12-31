'use server';

import { z } from 'zod';
import { authOrError, type ApiError } from '@/editor/server/entry-context';
import { inTenant, type TenantFailure } from '@/editor/server/in-tenant';
import { isEntryOf } from '@/editor/server/people';
import { loadShared, type Shared } from '@/editor/shared-preview';
import { QUESTION_MAX } from '@/lib/shared-preview';
import { newSharedPreviewKey } from '@/lib/shared-preview-key';
import type { SupabaseClient } from '@/lib/supabase/types';
import { draftPreviews } from '@/privileged/preview/share-route';

// „Deila forskoðun“ (architecture §7.5; 20270104100000_shared_preview.sql). Every export is an endpoint any
// signed-in user can call with any arguments: each validates them, takes the tenant from the caller's own, and lets
// RLS and the `api` functions decide under the caller's session. None saves a draft, publishes or revalidates a
// site. The database copies the draft itself: nothing here is sent as what a reader will see.

const base = { tenant: z.string().max(100), userId: z.uuid(), entryId: z.uuid() };
const version = z.number().int().positive();

export type ShareFailure =
  | TenantFailure
  | { ok: false; code: 'not_found' | 'conflict' | 'off' | 'not_open' | 'unavailable' }
  /** The draft can't be previewed: the keys of the fields at fault. */
  | { ok: false; code: 'draft_invalid'; fields: string[] };
/** What is shared after the change; null when the change was made and it could not be read after it. */
export type ShareResult = { ok: true; shared: Shared | null } | ShareFailure;
/** With the link's key, this once: it is stored nowhere. */
export type MadeResult = { ok: true; shared: Shared | null; key: string } | ShareFailure;

const CODES: Record<string, Exclude<ShareFailure['code'], 'draft_invalid'>> = {
  not_found: 'not_found',
  trashed: 'not_found',
  tenant_inactive: 'invalid',
  feature_off: 'off',
  version_conflict: 'conflict',
  not_open: 'not_open',
};

function refused(error: ApiError, status?: number): ShareFailure {
  const known = error.code === 'P0001' && Object.hasOwn(CODES, error.message ?? '') ? CODES[error.message!] : undefined;
  return { ok: false, code: known ?? authOrError({ error, status }) };
}

const after = (client: SupabaseClient, tenantId: string, entryId: string): Promise<Shared | null> => loadShared(client, tenantId, entryId).catch(() => null);

/** Whether „Forskoða“ would open the draft as it is saved; else what stands in the way. */
async function previews(entryId: string): Promise<ShareFailure | null> {
  const answer = await draftPreviews(entryId);
  if (answer.ok) return null;
  if (answer.failure === 'draft_invalid') return { ok: false, code: 'draft_invalid', fields: answer.fields ?? [] };
  return { ok: false, code: answer.failure === 'auth' || answer.failure === 'not_found' ? answer.failure : 'unavailable' };
}

/** A new link to the draft at the version on the screen; the one that was open ends. */
export async function sharePreviewAction(input: { tenant: string; userId: string; entryId: string; version: number; question: string }): Promise<MadeResult> {
  const args = z.strictObject({ ...base, version, question: z.string().trim().min(1).max(QUESTION_MAX) }).safeParse(input);
  if (!args.success) return { ok: false, code: 'invalid' };
  const { tenant, userId, entryId, question } = args.data;
  return inTenant<MadeResult>(tenant, userId, async (client, { id }) => {
    if (!(await isEntryOf(client, id, entryId))) return { ok: false, code: 'not_found' };
    const why = await previews(entryId);
    if (why) return why;
    const { key, hash } = newSharedPreviewKey();
    const { error, status } = await client.rpc('share_preview', { p_entry_id: entryId, p_expected_version: args.data.version, p_question: question, p_key_hash: hash });
    return error ? refused(error, status) : { ok: true, key, shared: await after(client, id, entryId) };
  });
}

/** The open link shows the draft at the version on the screen from now on. */
export async function updateSharedPreviewAction(input: { tenant: string; userId: string; entryId: string; version: number }): Promise<ShareResult> {
  const args = z.strictObject({ ...base, version }).safeParse(input);
  if (!args.success) return { ok: false, code: 'invalid' };
  const { tenant, userId, entryId } = args.data;
  return inTenant<ShareResult>(tenant, userId, async (client, { id }) => {
    if (!(await isEntryOf(client, id, entryId))) return { ok: false, code: 'not_found' };
    const why = await previews(entryId);
    if (why) return why;
    const { error, status } = await client.rpc('update_shared_preview', { p_entry_id: entryId, p_expected_version: args.data.version });
    return error ? refused(error, status) : { ok: true, shared: await after(client, id, entryId) };
  });
}

/** Ends the open link; one that is ended already is no error. */
export async function closeSharedPreviewAction(input: { tenant: string; userId: string; entryId: string }): Promise<ShareResult> {
  const args = z.strictObject(base).safeParse(input);
  if (!args.success) return { ok: false, code: 'invalid' };
  const { tenant, userId, entryId } = args.data;
  return inTenant<ShareResult>(tenant, userId, async (client, { id }) => {
    if (!(await isEntryOf(client, id, entryId))) return { ok: false, code: 'not_found' };
    const { error, status } = await client.rpc('close_shared_preview', { p_entry_id: entryId });
    return error ? refused(error, status) : { ok: true, shared: await after(client, id, entryId) };
  });
}

/** Anybody who edits the site may remove an answer, of this entry; one that is gone already is no error. */
export async function removePreviewAnswerAction(input: { tenant: string; userId: string; entryId: string; answerId: string }): Promise<ShareResult> {
  const args = z.strictObject({ ...base, answerId: z.uuid() }).safeParse(input);
  if (!args.success) return { ok: false, code: 'invalid' };
  const { tenant, userId, entryId, answerId } = args.data;
  return inTenant<ShareResult>(tenant, userId, async (client, { id }) => {
    const there = await client.from('preview_answer_list').select('id').eq('tenant_id', id).eq('entry_id', entryId).eq('id', answerId).limit(1);
    if (there.error) return refused(there.error, there.status);
    if ((there.data ?? []).length > 0) {
      const { error, status } = await client.rpc('remove_preview_answer', { p_answer_id: answerId });
      if (error) return refused(error, status);
    }
    return { ok: true, shared: await after(client, id, entryId) };
  });
}
