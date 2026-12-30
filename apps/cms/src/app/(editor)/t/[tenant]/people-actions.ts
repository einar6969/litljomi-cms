'use server';

import { z } from 'zod';
import { NOTE_MAX, type Note } from '@/editor/people';
import { authOrError, type ApiError } from '@/editor/server/entry-context';
import { inTenant, type TenantFailure } from '@/editor/server/in-tenant';
import { isEntryOf, isNoteOf, readNotes } from '@/editor/server/people';
import { getModule } from '@/modules/registry';

// Notes and „Allt er rétt“ (decision 117; 20270101100000_people.sql). Every export is an endpoint any signed-in
// user can call with any arguments: each validates them, takes the tenant from the caller's own, and lets RLS and
// the `api` functions decide under the caller's session. **None of them publishes, saves a draft or asks for a
// release (117.11),** and none revalidates a site: a note is no content, and a confirmation is a date.
// Each carries a name, so each takes the user its page was opened for and is `auth` for anybody else's session.

const id = z.uuid();
const slug = z.string().max(100);
const text = z.string().trim().min(1).max(NOTE_MAX);
const day = z.iso.date().nullable();
/** A field's key, as the database allows one. */
const field = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).nullable();

export type NoteFailure = TenantFailure | { ok: false; code: 'not_found' | 'too_many' };
/**
 * The entry's notes as they are after the change, so that the page shows what is stored and not what it hoped. Null when
 * the change was made and they could not be read after it: never a failure, or a note tried again would be there twice.
 */
export type NotesResult = { ok: true; notes: Note[] | null } | NoteFailure;

function refused(error: ApiError, status?: number): NoteFailure {
  if (error.code === 'P0001' && error.message === 'too_many_notes') return { ok: false, code: 'too_many' };
  if (error.code === 'P0001' && error.message === 'not_found') return { ok: false, code: 'not_found' };
  return { ok: false, code: authOrError({ error, status }) };
}

/**
 * Does one thing to an entry's notes and reads them again: only an entry of the tenant in the address, and
 * only a note of that entry. A note that isn't there is `not_found`, but for a removal, which has nothing to do.
 */
const changing = (tenant: string, userId: string, entryId: string, noteId: string | null, fn: string, args: Record<string, unknown>): Promise<NotesResult> =>
  inTenant<NotesResult>(tenant, userId, async (client, { id: tenantId }) => {
    const there = noteId === null ? await isEntryOf(client, tenantId, entryId) : await isNoteOf(client, tenantId, entryId, noteId);
    if (!there && fn !== 'remove_entry_note') return { ok: false, code: 'not_found' };
    const { error, status } = there ? await client.rpc(fn, args) : { error: null, status: 200 };
    if (error) return refused(error, status);
    const notes = await readNotes(client, tenantId, [entryId]);
    return { ok: true, notes: notes.ok ? notes.value : null };
  });

export async function addNoteAction(input: { tenant: string; userId: string; entryId: string; field: string | null; text: string; remindOn: string | null }): Promise<NotesResult> {
  const args = z.strictObject({ tenant: slug, userId: id, entryId: id, field, text, remindOn: day }).safeParse(input);
  if (!args.success) return { ok: false, code: 'invalid' };
  const { tenant, userId, entryId, ...note } = args.data;
  return changing(tenant, userId, entryId, null, 'add_entry_note', { p_entry_id: entryId, p_field: note.field, p_text: note.text, p_remind_on: note.remindOn });
}

/** Its author's alone; anybody else's is `not_found`. */
export async function changeNoteAction(input: { tenant: string; userId: string; entryId: string; noteId: string; text: string; remindOn: string | null }): Promise<NotesResult> {
  const args = z.strictObject({ tenant: slug, userId: id, entryId: id, noteId: id, text, remindOn: day }).safeParse(input);
  if (!args.success) return { ok: false, code: 'invalid' };
  const { tenant, userId, entryId, noteId, ...note } = args.data;
  return changing(tenant, userId, entryId, noteId, 'change_entry_note', { p_note_id: noteId, p_text: note.text, p_remind_on: note.remindOn });
}

/** Anybody who edits the site may; one that is gone already is no error. */
export async function removeNoteAction(input: { tenant: string; userId: string; entryId: string; noteId: string }): Promise<NotesResult> {
  const args = z.strictObject({ tenant: slug, userId: id, entryId: id, noteId: id }).safeParse(input);
  if (!args.success) return { ok: false, code: 'invalid' };
  return changing(args.data.tenant, args.data.userId, args.data.entryId, args.data.noteId, 'remove_entry_note', { p_note_id: args.data.noteId });
}

/** „Allt er rétt“ for a type the module says goes stale. Answers with the day it now stands from. */
export async function confirmTypeAction(input: { tenant: string; userId: string; type: string }): Promise<{ ok: true; on: string } | NoteFailure> {
  const args = z.strictObject({ tenant: slug, userId: id, type: z.string().min(1).max(100) }).safeParse(input);
  if (!args.success) return { ok: false, code: 'invalid' };
  return inTenant(args.data.tenant, args.data.userId, async (client, tenant) => {
    if (getModule(tenant.slug)?.review?.[args.data.type] === undefined) return { ok: false as const, code: 'invalid' as const };
    const { data, error, status } = await client.rpc('confirm_type', { p_tenant_id: tenant.id, p_type: args.data.type });
    return error ? refused(error, status) : { ok: true as const, on: z.iso.date().parse(data) };
  });
}
