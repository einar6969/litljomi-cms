import 'server-only';
import type { StructureNode } from '@litljomi/cms-schema';
import type { SupabaseClient } from '@/lib/supabase/types';
import {
  deriveBand,
  needsPublishedCount,
  OVERVIEW_STATUS_FIELDS,
  overviewTypes,
  summarizeStatus,
  usableSiteUrl,
  waitingIds,
  type Band,
  type EntryCount,
  type OverviewEntry,
  type OverviewPage,
  type OverviewSite,
  type OverviewStatusRow,
  type Read,
  type StatusSummary,
} from '../overview';

export type TenantOverviewData = {
  band: Band;
  /** The count line of each list type whose two reads succeeded. */
  counts: ReadonlyMap<string, EntryCount>;
  recent: Read<OverviewEntry[]>;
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
  /**
   * The list picture of each waiting entry whose type has one (`preview.media`), by entry id: the
   * file's id, or null when the entry has none (an empty box). An entry of a type without a picture
   * is not in it.
   */
  thumbs: ReadonlyMap<string, string | null>;
  pages: OverviewPage[];
  pagesFailed: boolean;
  status: Read<StatusSummary>;
};

type MediaRef = { entry_id: string; asset_id: string; type: string; path: string };

type Answer<T> = { data: T | null; error: { code?: string } | null; count?: number | null };
type Query = PromiseLike<Answer<unknown>>;

const ENTRY_COLUMNS = 'id, type, title, status, updated_at, slug, first_published_at, archived_at';
export const OVERVIEW_STATUS_COLUMNS = OVERVIEW_STATUS_FIELDS.join(', ');
const RECENT_LIMIT = 5;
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
 * Everything the tenant home's overview shows, read in parallel under the editor's own session
 * (§4.5): RLS decides the rows, and every read is also scoped to the tenant. Each read fails on its
 * own into a result the page can show. No read selects `data` or a column it does not use (`slug` and the
 * two dates make an entry's address, editor/entry-url.ts).
 *
 * Some reads wait for the first round. The two published counts run only when the band has reached
 * "nothing proven, n = 0". The waiting entries, and their pictures through `api.draft_asset_refs`
 * (`mediaPathOf` gives a type's `preview.media` reference path), are read only when some wait: the
 * first `WAITING_SHOWN`, or with `showWaiting` up to `WAITING_LIMIT`.
 */
export async function loadTenantOverview(
  client: SupabaseClient,
  {
    tenantId,
    structure,
    showWaiting,
    mediaPathOf = () => null,
  }: { tenantId: string; structure: StructureNode[]; showWaiting: boolean; mediaPathOf?: (type: string) => string | null },
): Promise<TenantOverviewData> {
  const { list, singletons } = overviewTypes(structure);
  const known = [...list, ...singletons].map((item) => item.type);
  const entries = () => client.from('entry_list');

  const readRecent = async (): Promise<Read<OverviewEntry[]>> =>
    known.length === 0
      ? { ok: true, value: [] }
      : rows<OverviewEntry>(
          entries()
            .select(ENTRY_COLUMNS)
            .eq('tenant_id', tenantId)
            .is('archived_at', null)
            .in('type', known)
            .order('updated_at', { ascending: false })
            .limit(RECENT_LIMIT),
        );

  const readCount = async ({ type }: { type: string }): Promise<[string, EntryCount] | null> => {
    const live = () => entries().select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('type', type).is('archived_at', null);
    // The list's Uppkast filter: never published (entry-list-filter.ts).
    const [total, drafts] = await Promise.all([count(live()), count(live().eq('status', 'draft').is('first_published_at', null))]);
    return total.ok && drafts.ok ? [type, { total: total.value, drafts: drafts.value }] : null;
  };

  const [site, changed, status, abandoned, counts, pageRows, firstRecent] = await Promise.all([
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
    Promise.all(list.map(readCount)),
    singletons.length === 0
      ? ({ ok: true, value: [] } satisfies Read<OverviewEntry[]>)
      : rows<OverviewEntry>(
          entries()
            .select(ENTRY_COLUMNS)
            .eq('tenant_id', tenantId)
            .is('archived_at', null)
            .in(
              'type',
              singletons.map((item) => item.type),
            ),
        ),
    readRecent(),
  ]);

  const summary = summarizeReads(status, abandoned);
  const changedIds = mapRead(changed, (found) => found.map((row) => row.id));
  const bandReads = { site, changed: changedIds, status: summary };
  const waiting = changedIds.ok && summary.ok ? waitingIds(changedIds.value, summary.value) : [];
  const showingWaiting = showWaiting && waiting.length > WAITING_SHOWN;
  const listed = waiting.slice(0, showingWaiting ? WAITING_LIMIT : WAITING_SHOWN);
  const withMedia = new Set(known.filter((type) => mediaPathOf(type) !== null));

  const needsCounts = needsPublishedCount(bandReads);
  const [waitingRows, refs, published, currentlyPublished] = await Promise.all([
    listed.length === 0
      ? ({ ok: true, value: [] } satisfies Read<OverviewEntry[]>)
      : rows<OverviewEntry>(entries().select(ENTRY_COLUMNS).eq('tenant_id', tenantId).in('id', listed)),
    listed.length === 0 || withMedia.size === 0
      ? ({ ok: true, value: [] } satisfies Read<MediaRef[]>)
      : rows<MediaRef>(client.from('draft_asset_refs').select('entry_id, asset_id, type, path').eq('tenant_id', tenantId).in('entry_id', listed).order('asset_id')),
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
  // an archived entry that waits keeps an empty box.
  const thumbs = new Map<string, string | null>();
  for (const row of waitingSorted.ok ? waitingSorted.value : []) if (withMedia.has(row.type)) thumbs.set(row.id, null);
  for (const ref of refs.ok ? refs.value : []) {
    if (thumbs.get(ref.entry_id) === null && ref.path === mediaPathOf(ref.type)) thumbs.set(ref.entry_id, ref.asset_id);
  }

  const found = pageRows.ok ? pageRows.value : [];
  return {
    band: deriveBand({ ...bandReads, published, currentlyPublished }),
    counts: new Map(counts.filter((entry) => entry !== null)),
    recent: firstRecent,
    waiting: waitingSorted,
    waitingTotal: waiting.length,
    showingWaiting,
    thumbs,
    pages: singletons.map(({ type, label }) => ({ type, label, entry: found.find((row) => row.type === type) ?? null })),
    pagesFailed: !pageRows.ok,
    status: summary,
  };
}
