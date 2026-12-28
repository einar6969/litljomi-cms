import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { publicationState, takePage, type ActivityGroup, type PublicationState } from '../activity';
import type { ActivityCursor, ActivityRow } from '../history';
import type { OverviewStatusRow, Read } from '../overview';

/** One page of „Virkni“ as read: its lines with what their pictures, links and states are made of. */
export type ActivityFacts = {
  groups: ActivityGroup[];
  /** Where the next page starts; null when nothing older is recorded. */
  next: ActivityCursor | null;
  /** What each publication may claim, by the event's key (editor/activity.ts). */
  states: ReadonlyMap<string, PublicationState>;
  /** An entry's list picture: the file's id, or null when it has none. An entry shown without a picture is not in it. */
  thumbs: ReadonlyMap<string, string | null>;
  /** Of the files named, those in the library now: one in the trash has no page to open. */
  files: ReadonlySet<string>;
};

/** The events of the first read: a page's, what the page lists elsewhere, and usually the end of its last line. */
const FIRST_READ = 100;
/** Each further read, for a page that did not end: the function's own bound. */
const NEXT_READ = 200;
/** An hour that never pauses (an import of files' details, say) is read no further than this. */
export const ACTIVITY_READ_MOST = 500;

/** Which events: of the tenant's, those of the types its start page knows, and changes to its files. */
type Source = { tenantId: string; types: readonly string[] };

/** One call of `api.tenant_activity` with the editor's session; a failure is a result with its code only. */
export async function readActivity(client: SupabaseClient, { tenantId, types }: Source, before: ActivityCursor | null, limit = FIRST_READ): Promise<Read<ActivityRow[]>> {
  try {
    const { data, error } = await client.rpc('tenant_activity', {
      p_tenant_id: tenantId,
      p_types: [...types],
      p_before_at: before?.at ?? null,
      p_before_key: before?.key ?? null,
      p_limit: limit,
    });
    return error ? { ok: false, code: error.code } : { ok: true, value: (data ?? []) as ActivityRow[] };
  } catch {
    return { ok: false, code: 'unknown' };
  }
}

/**
 * The page that begins with `first` (what `readActivity` answered from the page's cursor). It reads
 * further only when the page does not end there, at most `ACTIVITY_READ_MOST` events in all.
 */
export async function pageOf(client: SupabaseClient, source: Source, first: Read<ActivityRow[]>, omit: ReadonlySet<string>): Promise<Read<{ groups: ActivityGroup[]; next: ActivityCursor | null }>> {
  let read = first;
  let asked = FIRST_READ;
  let rows: ActivityRow[] = [];
  for (;;) {
    if (!read.ok) return read;
    rows = [...rows, ...read.value];
    const page = takePage(rows, { complete: read.value.length < asked, omit, force: rows.length >= ACTIVITY_READ_MOST });
    if (page) return { ok: true, value: page };
    const { at, key } = rows.at(-1)!;
    asked = NEXT_READ;
    read = await readActivity(client, source, { at, key }, asked);
  }
}

/** The states of the page's publications. `status` is the overview's read of `api.publication_status`. */
export function statesOf(groups: readonly ActivityGroup[], status: Read<OverviewStatusRow[]>): ReadonlyMap<string, PublicationState> {
  const byEntry = status.ok ? new Map(status.value.map((row) => [row.entry_id, row])) : null;
  return new Map(groups.filter((g) => g.kind === 'published').flatMap((g) => g.rows.map((row) => [row.key, publicationState(row, byEntry)] as const)));
}

/** The entries the page shows with a picture where their type has one, with their types: those in the trash have none to show. */
export const entriesPictured = (groups: readonly ActivityGroup[]): ReadonlyMap<string, string> =>
  new Map(
    groups
      .filter((g) => g.kind !== 'moved' && g.kind !== 'details')
      .flatMap((g) => g.rows)
      .flatMap((row) => (row.entry_id !== null && row.entry_type !== null && row.archived_at === null ? [[row.entry_id, row.entry_type] as const] : [])),
  );

/** The files whose details the page says were changed, each once. */
export const filesNamed = (groups: readonly ActivityGroup[]): string[] => [...new Set(groups.flatMap((g) => g.rows.flatMap((row) => (row.asset_id === null ? [] : [row.asset_id]))))];

/** Ids asked for at once: they go in the address. */
const IDS_AT_ONCE = 100;

/** Of these files, the ones in the library and not in the trash. One that can't be read is not among them: its line then has no link. */
export async function filesInLibrary(client: SupabaseClient, tenantId: string, ids: readonly string[]): Promise<ReadonlySet<string>> {
  const some = async (asked: string[]): Promise<string[]> => {
    try {
      const { data, error } = await client.from('asset_list').select('id').eq('tenant_id', tenantId).is('archived_at', null).in('id', asked);
      return error ? [] : ((data ?? []) as { id: string }[]).map((row) => row.id);
    } catch {
      return [];
    }
  };
  const found = await Promise.all(Array.from({ length: Math.ceil(ids.length / IDS_AT_ONCE) }, (_, i) => some(ids.slice(i * IDS_AT_ONCE, (i + 1) * IDS_AT_ONCE))));
  return new Set(found.flat());
}
