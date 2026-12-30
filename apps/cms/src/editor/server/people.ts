import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { OverviewEntry, Read } from '../overview';
import { DUE_LISTED, isStale, lastReviewed, LISTED, todayOf, type Note, type Reviewed } from '../people';
import { rows, settle } from './tenant-overview';

// What the database keeps of people working together (20270101100000_people.sql; decision 117), read with the
// editor's own session: RLS decides the rows, and every read is scoped to the tenant besides. Each read fails on
// its own into a result the page can say (F9): „not read“ is never shown as „nothing there“.

const NOTE_COLUMNS = 'id, entry_id, field, text, remind_on, author_id, written_on, place';
const ENTRY_COLUMNS = 'id, type, title, status, updated_at, updated_by, slug, first_published_at, archived_at';

/** The notes on these entries (at most `LISTED` of them), on the entry itself or on its fields. */
export const readNotes = (client: SupabaseClient, tenantId: string, entryIds: readonly string[]): Promise<Read<Note[]>> =>
  entryIds.length === 0
    ? Promise.resolve({ ok: true, value: [] })
    : rows<Note>(client.from('entry_note_list').select(NOTE_COLUMNS).eq('tenant_id', tenantId).in('entry_id', entryIds.slice(0, LISTED)).order('entry_id').order('place'));

/**
 * The newest note on each of these entries (the start page's quiet line under a row). Read newest first across
 * them all, so that should the API cut a very long answer (`max_rows`), what is lost is the oldest: an entry
 * may then show none, never an older note as its newest.
 */
export async function readNewestNotes(client: SupabaseClient, tenantId: string, entryIds: readonly string[]): Promise<Read<Map<string, Note>>> {
  if (entryIds.length === 0) return { ok: true, value: new Map() };
  const found = await rows<Note>(client.from('entry_note_list').select(NOTE_COLUMNS).eq('tenant_id', tenantId).in('entry_id', [...entryIds]).order('written_on', { ascending: false }).order('place', { ascending: false }));
  if (!found.ok) return found;
  const newest = new Map<string, Note>();
  for (const note of found.value) if (!newest.has(note.entry_id)) newest.set(note.entry_id, note);
  return { ok: true, value: newest };
}

/** Whether an entry the caller can see is this tenant's, outside the trash: someone may edit two, and the address names one. */
export async function isEntryOf(client: SupabaseClient, tenantId: string, entryId: string): Promise<boolean> {
  const { data, error } = await client.from('entry_list').select('id').eq('tenant_id', tenantId).eq('id', entryId).is('archived_at', null).limit(1);
  if (error) throw new Error(`entry_list: ${error.code}`);
  return (data ?? []).length > 0;
}

/** Whether a note is on this entry of this tenant. */
export async function isNoteOf(client: SupabaseClient, tenantId: string, entryId: string, noteId: string): Promise<boolean> {
  const { data, error } = await client.from('entry_note_list').select('id').eq('tenant_id', tenantId).eq('entry_id', entryId).eq('id', noteId).limit(1);
  if (error) throw new Error(`entry_note_list: ${error.code}`);
  return (data ?? []).length > 0;
}

/** The ids go in the read's address, which has a limit of its own: so many at a time. */
const IDS_AT_ONCE = 100;

async function entriesById(client: SupabaseClient, tenantId: string, ids: readonly string[]): Promise<Read<Map<string, OverviewEntry>>> {
  const all = [...new Set(ids)];
  const parts = Array.from({ length: Math.ceil(all.length / IDS_AT_ONCE) }, (_, i) => all.slice(i * IDS_AT_ONCE, (i + 1) * IDS_AT_ONCE));
  const reads = await Promise.all(parts.map((part) => rows<OverviewEntry>(client.from('entry_list').select(ENTRY_COLUMNS).eq('tenant_id', tenantId).is('archived_at', null).in('id', part))));
  const found = new Map<string, OverviewEntry>();
  for (const read of reads) {
    if (!read.ok) return read;
    for (const entry of read.value) found.set(entry.id, entry);
  }
  return { ok: true, value: found };
}

export type WithEntry<T> = { item: T; entry: OverviewEntry };

/** What `items` are about, beside each; one whose entry is gone meanwhile is left out. */
export async function withEntries<T extends { entry_id: string }>(client: SupabaseClient, tenantId: string, items: Read<T[]>): Promise<Read<WithEntry<T>[]>> {
  if (!items.ok) return items;
  const entries = await entriesById(client, tenantId, items.value.map((item) => item.entry_id));
  if (!entries.ok) return entries;
  return { ok: true, value: items.value.flatMap((item) => { const entry = entries.value.get(item.entry_id); return entry ? [{ item, entry }] : []; }) };
}

export type DueNote = { item: Note; entry: OverviewEntry };

/**
 * The dated notes whose day has come, the longest due first (117.12): `DUE_LISTED` of them, and whether there are
 * `more`, which the page says rather than leaving any out unsaid (Einar, 2026-12-30).
 */
export async function readDueNotes(client: SupabaseClient, tenantId: string, now: Date): Promise<{ due: Read<DueNote[]>; more: boolean }> {
  const found = await rows<Note>(client.from('entry_note_list').select(NOTE_COLUMNS).eq('tenant_id', tenantId).lte('remind_on', todayOf(now)).order('remind_on').order('id').limit(DUE_LISTED + 1));
  return { due: await withEntries(client, tenantId, found.ok ? { ok: true, value: found.value.slice(0, DUE_LISTED) } : found), more: found.ok && found.value.length > DUE_LISTED };
}

export type Change = { entry_id: string; saved_by: string; saved_at: string };
export type ChangedEntry = { item: Change; entry: OverviewEntry };

/** What somebody else has changed since the reader's last visit and they have not opened, newest first (`api.changes_since_visit`). */
export const readChanges = (client: SupabaseClient, tenantId: string, limit: number = LISTED): Promise<Read<Change[]>> =>
  rows<Change>(client.rpc('changes_since_visit', { p_tenant_id: tenantId, p_limit: limit }));

export const readChangedEntries = async (client: SupabaseClient, tenantId: string): Promise<Read<ChangedEntry[]>> => withEntries(client, tenantId, await readChanges(client, tenantId));

export type TypeReview = { type: string; reviewed: Reviewed; confirmedBy: string | null; stale: boolean };

/**
 * When each type the module names in `review` was last known right, and whether that is too long ago. A type the
 * tenant has nothing of is not in it. `review`: the module's months for each type.
 */
export async function readReviews(client: SupabaseClient, tenantId: string, review: Readonly<Record<string, number>>, now: Date): Promise<Read<TypeReview[]>> {
  const types = Object.keys(review);
  if (types.length === 0) return { ok: true, value: [] };
  const [confirmed, ...changed] = await Promise.all([
    rows<{ type: string; confirmed_by: string; confirmed_on: string }>(client.from('type_confirmation_list').select('type, confirmed_by, confirmed_on').eq('tenant_id', tenantId).in('type', types)),
    ...types.map((type) =>
      settle<string | null>(client.from('entry_list').select('updated_at').eq('tenant_id', tenantId).eq('type', type).is('archived_at', null).order('updated_at', { ascending: false }).limit(1), ({ data }) => ({
        ok: true,
        value: ((data ?? []) as { updated_at: string }[])[0]?.updated_at ?? null,
      })),
    ),
  ]);
  if (!confirmed.ok) return confirmed;
  const reviews: TypeReview[] = [];
  for (const [i, type] of types.entries()) {
    const change = changed[i]!;
    if (!change.ok) return change;
    if (change.value === null) continue;
    const confirmation = confirmed.value.find((row) => row.type === type) ?? null;
    const reviewed = lastReviewed(change.value, confirmation?.confirmed_on ?? null)!;
    reviews.push({ type, reviewed, confirmedBy: reviewed.by === 'confirmation' ? (confirmation?.confirmed_by ?? null) : null, stale: isStale(reviewed, review[type]!, now) });
  }
  return { ok: true, value: reviews };
}
