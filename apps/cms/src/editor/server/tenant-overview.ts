import 'server-only';
import type { StructureNode } from '@litljomi/cms-schema';
import type { SupabaseClient } from '@/lib/supabase/types';
import { ACTIVITY_DAYS, type PublicationRow, type SaveRow, type TrashRow } from '../activity';
import {
  deriveBand,
  needsPublishedCount,
  OVERVIEW_STATUS_FIELDS,
  overviewTypes,
  summarizeStatus,
  TRASH_WARNING_DAYS,
  usableSiteUrl,
  waitingIds,
  type Band,
  type OverviewEntry,
  type OverviewSite,
  type OverviewStatusRow,
  type Read,
  type StatusSummary,
} from '../overview';

export type TenantOverviewData = {
  band: Band;
  /**
   * The waiting entries the page lists, in `waitingIds`' order (failures first), up to
   * `WAITING_SHOWN`, or up to `WAITING_LIMIT` with `showWaiting` (`?breytingar=1`). Empty when nothing
   * waits or what waits cannot be told (the band says which).
   */
  waiting: Read<OverviewEntry[]>;
  /** How many entries wait in all: the band's n, 0 when it cannot be told. */
  waitingTotal: number;
  /** `waiting` holds every waiting entry it can (`?breytingar=1` and more than `WAITING_SHOWN` wait). */
  showingWaiting: boolean;
  /** Entries never published, not in the trash, newest first: at most `DRAFTS_SHOWN`. */
  drafts: Read<OverviewEntry[]>;
  /**
   * The list picture of each entry the page shows with one (waiting, drafts, the timeline's), by
   * entry id: the file's id, or null when the entry has none. An entry of a type without a picture is
   * not in it.
   */
  thumbs: ReadonlyMap<string, string | null>;
  /** The timeline's sources (editor/activity.ts), each a read of its own. */
  publications: Read<PublicationRow[]>;
  saves: Read<SaveRow[]>;
  trash: Read<TrashRow[]>;
  /** Entries in the trash that are deleted for good within `TRASH_WARNING_DAYS`, and the soonest. */
  trashSoon: { count: number; soonest: string | null };
  status: Read<StatusSummary>;
};

type MediaRef = { entry_id: string; asset_id: string; type: string; path: string };

type Answer<T> = { data: T | null; error: { code?: string } | null; count?: number | null };
type Query = PromiseLike<Answer<unknown>>;

const ENTRY_COLUMNS = 'id, type, title, status, updated_at, updated_by, slug, first_published_at, archived_at, draft_version, published_draft_version';
const PUBLICATION_COLUMNS = 'entry_id, title, requested_by, committed_at, type, slug, archived_at';
const TRASH_COLUMNS = 'id, type, title, trashed_at, trashed_by';
export const OVERVIEW_STATUS_COLUMNS = OVERVIEW_STATUS_FIELDS.join(', ');
/** The timeline's reads: the newest publications and saves of the window, each at most this many. */
const ACTIVITY_READ = 24;
/** Unfinished drafts the start page lists. */
export const DRAFTS_SHOWN = 3;
// The trash warning's window lives beside the start page's wording (editor/overview.ts), which a
// view may read; this server-only loader uses it for its read.
export { TRASH_WARNING_DAYS };
/** The waiting entries the start page lists before „Sýna allar“. */
export const WAITING_SHOWN = 8;
/** The `.in('id', ...)` list goes in the URL, so it stays short. */
const WAITING_LIMIT = 50;
/** The stack's `max_rows`: asking for more cannot return more. */
const MAX_ROWS = 1000;

/** Runs a read. A failure of any kind is a result with its code, never a throw to the error page. */
async function settle<T>(query: Query, take: (answer: Answer<unknown>) => Read<T>): Promise<Read<T>> {
  try {
    const answer = await query;
    return answer.error ? { ok: false, code: answer.error.code ?? 'unknown' } : take(answer);
  } catch {
    return { ok: false, code: 'unknown' };
  }
}

const rows = <T>(query: Query): Promise<Read<T[]>> => settle(query, ({ data }) => ({ ok: true, value: (data ?? []) as T[] }));

/** Rows whose count must prove they are all of them: fewer rows than the count is capped, a failed read. */
const allRows = <T>(query: Query): Promise<Read<T[]>> =>
  settle(query, ({ data, count }) => {
    const value = (data ?? []) as T[];
    if (typeof count !== 'number') return { ok: false, code: 'no_count' };
    return count > value.length ? { ok: false, code: 'capped' } : { ok: true, value };
  });

const count = (query: Query): Promise<Read<number>> =>
  settle(query, ({ count: exact }) => (typeof exact === 'number' ? { ok: true, value: exact } : { ok: false, code: 'no_count' }));

const mapRead = <T, U>(read: Read<T>, fn: (value: T) => U): Read<U> => (read.ok ? { ok: true, value: fn(read.value) } : read);

/**
 * No status filter, ever: the view has already picked each entry's latest request, so a filter
 * here does not fall back to an older one. It loses the entry, and with it the failure (§7.4).
 */
const readStatusRows = (client: SupabaseClient, tenantId: string): Promise<Read<OverviewStatusRow[]>> =>
  allRows<OverviewStatusRow>(client.from('publication_status').select(OVERVIEW_STATUS_COLUMNS, { count: 'exact' }).eq('tenant_id', tenantId).limit(MAX_ROWS));

/** The entries archived without ever being published (`summarizeStatus`'s `abandoned`). */
const readAbandoned = (client: SupabaseClient, tenantId: string): Promise<Read<{ id: string }[]>> =>
  allRows<{ id: string }>(
    client.from('entry_list').select('id', { count: 'exact' }).eq('tenant_id', tenantId).not('archived_at', 'is', null).is('first_published_at', null).limit(MAX_ROWS),
  );

/** The rows mean what they say only with both reads, so either one failing closes the status. */
function summarizeReads(status: Read<OverviewStatusRow[]>, abandoned: Read<{ id: string }[]>): Read<StatusSummary> {
  const abandonedIds = mapRead(abandoned, (found) => new Set(found.map((row) => row.id)));
  return abandonedIds.ok ? mapRead(status, (found) => summarizeStatus(found, abandonedIds.value)) : abandonedIds;
}

/**
 * What proves an entry live (§7.4), as the overview reads it: `proven` holds the entries whose
 * latest publish every active site confirmed. A failed or capped read is a failure the caller
 * treats as "nothing proven", never as a smaller set.
 */
export async function loadPublishProof(client: SupabaseClient, tenantId: string): Promise<Read<StatusSummary>> {
  const [status, abandoned] = await Promise.all([readStatusRows(client, tenantId), readAbandoned(client, tenantId)]);
  return summarizeReads(status, abandoned);
}

/**
 * Everything the start page reads from the database, in two rounds, under the editor's own session
 * (§4.5): RLS decides the rows, and every read is also scoped to the tenant. Each read fails on its
 * own into a result the page can show. No read selects `data` or a column it does not use.
 *
 * First round: the band (site, changed ids, status, abandoned), the timeline's three sources
 * (delivered publications, latest saves, the trash) over `ACTIVITY_DAYS`, and the unfinished drafts.
 * Second round, only when needed: the published counts at "nothing proven, n = 0", the waiting
 * entries by id, and one read of the pictures of every entry the page shows with one (`mediaPathOf`
 * gives a type's `preview.media` reference path).
 */
export async function loadTenantOverview(
  client: SupabaseClient,
  {
    tenantId,
    structure,
    showWaiting,
    mediaPathOf = () => null,
    now = new Date(),
  }: { tenantId: string; structure: StructureNode[]; showWaiting: boolean; mediaPathOf?: (type: string) => string | null; now?: Date },
): Promise<TenantOverviewData> {
  const { list, singletons } = overviewTypes(structure);
  const known = [...list, ...singletons].map((item) => item.type);
  const entries = () => client.from('entry_list');
  const since = new Date(now.getTime() - ACTIVITY_DAYS * 86_400_000).toISOString();
  const none = <T>(): Read<T[]> => ({ ok: true, value: [] });

  const horizon = new Date(now.getTime() + TRASH_WARNING_DAYS * 86_400_000).toISOString();
  const [site, changed, status, abandoned, publications, saves, drafts, trash, trashSoon] = await Promise.all([
    settle<OverviewSite | null>(
      client.from('tenant_sites').select('base_url').eq('tenant_id', tenantId).eq('active', true).order('base_url').limit(1),
      ({ data }) => {
        const [row] = (data ?? []) as { base_url: string }[];
        return { ok: true, value: row ? { url: usableSiteUrl(row.base_url) } : null };
      },
    ),
    allRows<{ id: string }>(
      entries().select('id', { count: 'exact' }).eq('tenant_id', tenantId).eq('status', 'changed').order('updated_at', { ascending: false }).limit(MAX_ROWS),
    ),
    readStatusRows(client, tenantId),
    readAbandoned(client, tenantId),
    known.length === 0
      ? none<PublicationRow>()
      : rows<PublicationRow>(
          client
            .from('revision_list')
            .select(PUBLICATION_COLUMNS)
            .eq('tenant_id', tenantId)
            .eq('delivered', true)
            .in('type', known)
            .gte('committed_at', since)
            .order('committed_at', { ascending: false })
            .limit(ACTIVITY_READ),
        ),
    known.length === 0
      ? none<SaveRow>()
      : rows<SaveRow>(
          entries().select(ENTRY_COLUMNS).eq('tenant_id', tenantId).is('archived_at', null).in('type', known).gte('updated_at', since).order('updated_at', { ascending: false }).limit(ACTIVITY_READ),
        ),
    known.length === 0
      ? none<OverviewEntry>()
      : rows<OverviewEntry>(
          entries()
            .select(ENTRY_COLUMNS)
            .eq('tenant_id', tenantId)
            .eq('status', 'draft')
            .is('first_published_at', null)
            .is('archived_at', null)
            .in('type', known)
            .order('updated_at', { ascending: false })
            .limit(DRAFTS_SHOWN),
        ),
    // The timeline's trash: what was moved there within the window, newest first.
    rows<TrashRow>(
      client.from('trash_list').select(TRASH_COLUMNS).eq('tenant_id', tenantId).eq('kind', 'entry').gte('trashed_at', since).order('trashed_at', { ascending: false }).limit(ACTIVITY_READ),
    ),
    // The warning: how many entries are deleted for good within TRASH_WARNING_DAYS, and the soonest.
    settle<{ count: number; soonest: string | null }>(
      client.from('trash_list').select('purge_after', { count: 'exact' }).eq('tenant_id', tenantId).eq('kind', 'entry').lte('purge_after', horizon).order('purge_after').limit(1),
      ({ data, count }) => {
        const [first] = (data ?? []) as { purge_after: string }[];
        return { ok: true, value: { count: typeof count === 'number' ? count : 0, soonest: first?.purge_after ?? null } };
      },
    ),
  ]);

  const summary = summarizeReads(status, abandoned);
  const changedIds = mapRead(changed, (found) => found.map((row) => row.id));
  const bandReads = { site, changed: changedIds, status: summary };
  const waiting = changedIds.ok && summary.ok ? waitingIds(changedIds.value, summary.value) : [];
  const showingWaiting = showWaiting && waiting.length > WAITING_SHOWN;
  const listed = waiting.slice(0, showingWaiting ? WAITING_LIMIT : WAITING_SHOWN);
  const withMedia = new Set(known.filter((type) => mediaPathOf(type) !== null));
  // A draft that already waits (a refused or unconfirmed first publish) is listed once, as waiting.
  const waitingSet = new Set(waiting);
  const draftsShown = mapRead(drafts, (found) => found.filter((row) => !waitingSet.has(row.id)));

  // Every entry the page may show with a picture: what waits, the drafts, the timeline's sources.
  const pictured = new Set<string>(listed);
  for (const row of draftsShown.ok ? draftsShown.value : []) if (withMedia.has(row.type)) pictured.add(row.id);
  for (const row of publications.ok ? publications.value : []) if (withMedia.has(row.type)) pictured.add(row.entry_id);
  for (const row of saves.ok ? saves.value : []) if (withMedia.has(row.type)) pictured.add(row.id);
  const pictureIds = [...pictured].slice(0, WAITING_LIMIT + 2 * ACTIVITY_READ + DRAFTS_SHOWN);

  const needsCounts = needsPublishedCount(bandReads);
  const [waitingRows, refs, published, currentlyPublished] = await Promise.all([
    listed.length === 0 ? none<OverviewEntry>() : rows<OverviewEntry>(entries().select(ENTRY_COLUMNS).eq('tenant_id', tenantId).in('id', listed)),
    pictureIds.length === 0 || withMedia.size === 0
      ? none<MediaRef>()
      : rows<MediaRef>(client.from('draft_asset_refs').select('entry_id, asset_id, type, path').eq('tenant_id', tenantId).in('entry_id', pictureIds).order('asset_id')),
    needsCounts
      ? count(entries().select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).not('first_published_at', 'is', null).is('archived_at', null))
      : null,
    needsCounts ? count(entries().select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).in('status', ['published', 'changed'])) : null,
  ]);

  // In `waitingIds`' order: a request gone wrong before what is merely changed.
  const position = new Map(listed.map((id, i) => [id, i]));
  const waitingSorted = mapRead(waitingRows, (found) => [...found].sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0)));
  // A picture is decoration: a failed read leaves the rows without one. The first file at the type's
  // path, by id, so a gallery shows the same one each time. The view leaves archived entries out, so
  // an archived entry keeps an empty box.
  const types = new Map<string, string>();
  for (const row of waitingSorted.ok ? waitingSorted.value : []) types.set(row.id, row.type);
  for (const row of draftsShown.ok ? draftsShown.value : []) types.set(row.id, row.type);
  for (const row of publications.ok ? publications.value : []) types.set(row.entry_id, row.type);
  for (const row of saves.ok ? saves.value : []) types.set(row.id, row.type);
  const thumbs = new Map<string, string | null>();
  for (const id of pictured) if (withMedia.has(types.get(id) ?? '')) thumbs.set(id, null);
  for (const ref of refs.ok ? refs.value : []) {
    if (thumbs.get(ref.entry_id) === null && ref.path === mediaPathOf(ref.type)) thumbs.set(ref.entry_id, ref.asset_id);
  }

  return {
    band: deriveBand({ ...bandReads, published, currentlyPublished }),
    waiting: waitingSorted,
    waitingTotal: waiting.length,
    showingWaiting,
    drafts: draftsShown,
    thumbs,
    publications,
    saves,
    trash,
    trashSoon: trashSoon.ok ? trashSoon.value : { count: 0, soonest: null },
    status: summary,
  };
}
