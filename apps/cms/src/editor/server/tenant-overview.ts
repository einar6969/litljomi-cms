import 'server-only';
import type { StructureNode } from '@litljomi/cms-schema';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { ActivityCursor } from '../history';
import { LISTED } from '../people';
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
import { entriesPictured, filesInLibrary, filesNamed, pageOf, readActivity, statesOf, type ActivityFacts } from './activity';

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
  /** Entries never published, not in the trash, newest first: at most `DRAFTS_SHOWN`, or up to `WAITING_LIMIT` with `showWaiting`. */
  drafts: Read<OverviewEntry[]>;
  /** There are drafts that `DRAFTS_SHOWN` holds back, listed or not: the page's „Sýna allar“ is for them too. */
  draftsHeld: boolean;
  /**
   * The list picture of each entry the page shows with one (waiting, drafts, „Virkni“'s), by
   * entry id: the file's id, or null when the entry has none. An entry of a type without a picture is
   * not in it.
   */
  thumbs: ReadonlyMap<string, string | null>;
  /** The first page of „Virkni“ (editor/activity.ts). */
  activity: Read<ActivityFacts>;
  /** Entries in the trash that are deleted for good within `TRASH_WARNING_DAYS`, and the soonest. */
  trashSoon: Read<TrashSoon>;
  status: Read<StatusSummary>;
  /**
   * Whether the reads behind what waits to be published all succeeded, and if so whether the tenant has a site: what
   * the quiet day (SI-02) may claim. A failed one leaves `waiting` empty, which is not „nothing waits“.
   */
  publishing: Read<boolean>;
};

export type TrashSoon = { count: number; soonest: string | null };
type MediaRef = { entry_id: string; asset_id: string; type: string; path: string };

type Answer<T> = { data: T | null; error: { code?: string } | null; count?: number | null };
type Query = PromiseLike<Answer<unknown>>;

const ENTRY_COLUMNS = 'id, type, title, status, updated_at, updated_by, slug, first_published_at, archived_at, draft_version, published_draft_version';
export const OVERVIEW_STATUS_COLUMNS = OVERVIEW_STATUS_FIELDS.join(', ');
/** Unfinished drafts the start page lists. */
export const DRAFTS_SHOWN = 2;
// The trash warning's window lives beside the start page's wording (editor/overview.ts), which a
// view may read; this server-only loader uses it for its read.
export { TRASH_WARNING_DAYS };
/** The waiting entries the start page lists before „Sýna allar“. */
export const WAITING_SHOWN = 4;
/** The `.in('id', ...)` list goes in the URL, so it stays short: what waits, and the entries whose picture is read. */
const WAITING_LIMIT = 50;
const PICTURES_LIMIT = 100;
/** The stack's `max_rows`: asking for more cannot return more. */
const MAX_ROWS = 1000;

/** Runs a read. A failure of any kind is a result with its code, never a throw to the error page. */
export async function settle<T>(query: Query, take: (answer: Answer<unknown>) => Read<T>): Promise<Read<T>> {
  try {
    const answer = await query;
    return answer.error ? { ok: false, code: answer.error.code ?? 'unknown' } : take(answer);
  } catch {
    return { ok: false, code: 'unknown' };
  }
}

export const rows = <T>(query: Query): Promise<Read<T[]>> => settle(query, ({ data }) => ({ ok: true, value: (data ?? []) as T[] }));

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
 * The times that are set, each beside its entry (§6.1), read only as far as „Á dagskrá“ is sure to list them
 * all. A failed or capped read is a failure, and then nothing is held out of „Bíður þín“ for it: an entry is
 * listed there needlessly rather than nowhere.
 */
const readSet = (client: SupabaseClient, tenantId: string): Promise<Read<{ entry_id: string; action: string }[]>> =>
  allRows<{ entry_id: string; action: string }>(client.from('entry_schedule_list').select('entry_id, action', { count: 'exact' }).eq('tenant_id', tenantId).limit(LISTED - 1));

/** What the page lists above „Virkni“, as read: the changed entries, the requests, the unfinished drafts of the known types, and which entries have a time set. */
const readListed = (client: SupabaseClient, tenantId: string, known: readonly string[]) =>
  Promise.all([
    allRows<{ id: string }>(
      client.from('entry_list').select('id', { count: 'exact' }).eq('tenant_id', tenantId).eq('status', 'changed').order('updated_at', { ascending: false }).limit(MAX_ROWS),
    ),
    readStatusRows(client, tenantId),
    readAbandoned(client, tenantId),
    known.length === 0
      ? { ok: true as const, value: [] as OverviewEntry[] }
      : rows<OverviewEntry>(
          client
            .from('entry_list')
            .select(ENTRY_COLUMNS)
            .eq('tenant_id', tenantId)
            .eq('status', 'draft')
            .is('first_published_at', null)
            .is('archived_at', null)
            .in('type', [...known])
            .order('updated_at', { ascending: false })
            // More than are shown: those that wait or have a time set are taken out first.
            .limit(WAITING_LIMIT),
        ),
    readSet(client, tenantId),
  ]);

/**
 * Which entries those reads list: `listed` as waiting, `drafts` after them, and `ids`, both together. An
 * entry with a time set for its publication waits for nobody and is locked meanwhile, so neither lists it:
 * „Á dagskrá“ does. One whose latest request went wrong is listed all the same. The band still counts it
 * (`changedIds`), for its change is not yet on the site.
 */
function listedBy([changed, status, abandoned, found, set]: Awaited<ReturnType<typeof readListed>>, showWaiting: boolean) {
  const summary = summarizeReads(status, abandoned);
  const changedIds = mapRead(changed, (rows) => rows.map((row) => row.id));
  const setIds = new Set(set.ok ? set.value.filter((row) => row.action === 'publish').map((row) => row.entry_id) : []);
  const waiting = changedIds.ok && summary.ok ? waitingIds(changedIds.value.filter((id) => !setIds.has(id)), summary.value) : [];
  const showingWaiting = showWaiting && waiting.length > WAITING_SHOWN;
  const listed = waiting.slice(0, showingWaiting ? WAITING_LIMIT : WAITING_SHOWN);
  // A draft that already waits (a refused or unconfirmed first publish) is listed once, as waiting.
  const waitingSet = new Set(waiting);
  const unlisted = mapRead(found, (rows) => rows.filter((row) => !waitingSet.has(row.id) && !setIds.has(row.id)));
  const drafts = mapRead(unlisted, (rows) => (showWaiting ? rows : rows.slice(0, DRAFTS_SHOWN)));
  // Held back: more than are shown, or a read that was full and lost some of it to what waits.
  const draftsHeld = unlisted.ok && found.ok && (unlisted.value.length > DRAFTS_SHOWN || (found.value.length === WAITING_LIMIT && unlisted.value.length < found.value.length));
  return { summary, changedIds, waiting, showingWaiting, listed, drafts, draftsHeld, ids: new Set([...listed, ...(drafts.ok ? drafts.value.map((row) => row.id) : [])]) };
}

/** The types of the module's own lists and single pages. */
const knownTypes = (structure: StructureNode[]): string[] => {
  const { list, singletons } = overviewTypes(structure);
  return [...list, ...singletons].map((item) => item.type);
};

/** The files these entries' drafts refer to, for their pictures. */
export const readRefs = (client: SupabaseClient, tenantId: string, ids: readonly string[]): Promise<Read<MediaRef[]>> =>
  rows<MediaRef>(client.from('draft_asset_refs').select('entry_id, asset_id, type, path').eq('tenant_id', tenantId).in('entry_id', ids.slice(0, PICTURES_LIMIT)).order('asset_id'));

/**
 * Each entry's picture, from its type: the first file at the type's path, by id, so a gallery shows the
 * same one each time. A picture is decoration: a failed read leaves the rows without one.
 */
export function thumbsOf(types: ReadonlyMap<string, string>, refs: Read<MediaRef[]>, mediaPathOf: (type: string) => string | null): ReadonlyMap<string, string | null> {
  const thumbs = new Map<string, string | null>();
  for (const [id, type] of types) if (mediaPathOf(type) !== null) thumbs.set(id, null);
  for (const ref of refs.ok ? refs.value : []) {
    if (thumbs.get(ref.entry_id) === null && ref.path === mediaPathOf(ref.type)) thumbs.set(ref.entry_id, ref.asset_id);
  }
  return thumbs;
}

/**
 * Everything the start page reads from the database, in two rounds, under the editor's own session
 * (§4.5): RLS decides the rows, and every read is also scoped to the tenant. Each read fails on its
 * own into a result the page can show. No read selects `data` or a column it does not use.
 *
 * First round: the band (site, changed ids, status, abandoned), the newest activity
 * (`api.tenant_activity`), the unfinished drafts, the entries with a time set, and what the trash deletes soon.
 * Second round, only when needed: the published counts at "nothing proven, n = 0", the waiting
 * entries by id, one read of the pictures of every entry the page shows with one (`mediaPathOf`
 * gives a type's `preview.media` reference path), and which of the files „Virkni“ names are in the library.
 * Between them „Virkni“ reads on only when its page does not end in what was read (editor/server/activity.ts).
 */
export async function loadTenantOverview(
  client: SupabaseClient,
  {
    tenantId,
    structure,
    showWaiting,
    mediaPathOf = () => null,
    now = new Date(),
    onListed,
  }: {
    tenantId: string;
    structure: StructureNode[];
    showWaiting: boolean;
    mediaPathOf?: (type: string) => string | null;
    now?: Date;
    /** Told the entries the page's rows are of as soon as they are known, so that what else is read of them waits for nothing more. */
    onListed?: (entryIds: string[]) => void;
  },
): Promise<TenantOverviewData> {
  const known = knownTypes(structure);
  const entries = () => client.from('entry_list');
  const none = <T>(): Read<T[]> => ({ ok: true, value: [] });

  const horizon = new Date(now.getTime() + TRASH_WARNING_DAYS * 86_400_000).toISOString();
  const source = { tenantId, types: known };
  const [site, reads, newest, trashSoon] = await Promise.all([
    settle<OverviewSite | null>(
      client.from('tenant_sites').select('base_url').eq('tenant_id', tenantId).eq('active', true).order('base_url').limit(1),
      ({ data }) => {
        const [row] = (data ?? []) as { base_url: string }[];
        return { ok: true, value: row ? { url: usableSiteUrl(row.base_url) } : null };
      },
    ),
    readListed(client, tenantId, known),
    readActivity(client, source, null),
    // The warning: how many entries are deleted for good within TRASH_WARNING_DAYS, and the soonest.
    settle<TrashSoon>(
      client.from('trash_list').select('purge_after', { count: 'exact' }).eq('tenant_id', tenantId).eq('kind', 'entry').lte('purge_after', horizon).order('purge_after').limit(1),
      ({ data, count }) => {
        const [first] = (data ?? []) as { purge_after: string }[];
        return typeof count === 'number' ? { ok: true, value: { count, soonest: first?.purge_after ?? null } } : { ok: false, code: 'no_count' };
      },
    ),
  ]);

  const { summary, changedIds, waiting, showingWaiting, listed, drafts, draftsHeld, ids } = listedBy(reads, showWaiting);
  const page = await pageOf(client, source, newest, ids);
  const groups = page.ok ? page.value.groups : [];
  const bandReads = { site, changed: changedIds, status: summary };

  // Every entry the page may show with a picture: what waits (its type is read beside it), the drafts, the activity's.
  const types = new Map<string, string>(entriesPictured(groups));
  for (const row of drafts.ok ? drafts.value : []) types.set(row.id, row.type);
  const withMedia = known.some((type) => mediaPathOf(type) !== null);
  // The rows first: the read of pictures is bounded.
  const rowsDrafted = drafts.ok ? drafts.value.map((row) => row.id) : [];
  const pictured = [...new Set([...listed, ...rowsDrafted, ...types.keys()])].filter((id) => !types.has(id) || mediaPathOf(types.get(id)!) !== null);

  onListed?.([...listed, ...rowsDrafted]);

  const needsCounts = needsPublishedCount(bandReads);
  const [waitingRows, refs, files, published, currentlyPublished] = await Promise.all([
    listed.length === 0 ? none<OverviewEntry>() : rows<OverviewEntry>(entries().select(ENTRY_COLUMNS).eq('tenant_id', tenantId).in('id', listed)),
    pictured.length === 0 || !withMedia ? none<MediaRef>() : readRefs(client, tenantId, pictured),
    filesInLibrary(client, tenantId, filesNamed(groups)),
    needsCounts
      ? count(entries().select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).not('first_published_at', 'is', null).is('archived_at', null))
      : null,
    needsCounts ? count(entries().select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).in('status', ['published', 'changed'])) : null,
  ]);

  // In `waitingIds`' order: a request gone wrong before what is merely changed.
  const position = new Map(listed.map((id, i) => [id, i]));
  const waitingSorted = mapRead(waitingRows, (found) => [...found].sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0)));
  for (const row of waitingSorted.ok ? waitingSorted.value : []) types.set(row.id, row.type);
  // Pictures are for the types of the module's own lists and pages.
  const thumbs = thumbsOf(types, refs, (type) => (known.includes(type) ? mediaPathOf(type) : null));

  // The first of the reads that failed, else whether there is a site.
  const failed = [site, changedIds, summary, published, currentlyPublished].find((read) => read !== null && !read.ok);

  return {
    publishing: failed && !failed.ok ? failed : { ok: true, value: site.ok && site.value !== null },
    band: deriveBand({ ...bandReads, published, currentlyPublished }),
    waiting: waitingSorted,
    waitingTotal: waiting.length,
    showingWaiting,
    drafts,
    draftsHeld,
    thumbs,
    activity: mapRead(page, (found) => ({ ...found, states: statesOf(found.groups, reads[1]), thumbs, files })),
    trashSoon,
    status: summary,
  };
}

/**
 * The page of „Virkni“ that starts at `before` (null: the newest), for „Sýna eldri“: what the page
 * lists above is worked out again, since it may have changed, and with `showWaiting` as the page has it.
 */
export async function loadOlderActivity(
  client: SupabaseClient,
  { tenantId, structure, showWaiting, mediaPathOf, before }: { tenantId: string; structure: StructureNode[]; showWaiting: boolean; mediaPathOf: (type: string) => string | null; before: ActivityCursor | null },
): Promise<Read<ActivityFacts>> {
  const known = knownTypes(structure);
  const source = { tenantId, types: known };
  const [reads, first] = await Promise.all([readListed(client, tenantId, known), readActivity(client, source, before)]);
  const page = await pageOf(client, source, first, listedBy(reads, showWaiting).ids);
  if (!page.ok) return page;
  const { groups } = page.value;
  const types = new Map([...entriesPictured(groups)].filter(([, type]) => mediaPathOf(type) !== null));
  const [refs, files] = await Promise.all([types.size === 0 ? ({ ok: true, value: [] } as Read<MediaRef[]>) : readRefs(client, tenantId, [...types.keys()]), filesInLibrary(client, tenantId, filesNamed(groups))]);
  return { ok: true, value: { ...page.value, states: statesOf(groups, reads[1]), thumbs: thumbsOf(types, refs, mediaPathOf), files } };
}
