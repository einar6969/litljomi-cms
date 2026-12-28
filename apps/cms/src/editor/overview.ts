// The tenant overview's logic (spec §7.4), with no I/O: what the band says, which entries wait,
// what each pill shows, and the words for counts and times. Success is never shown before its
// proof exists, so a read that failed, was capped or is missing is never a smaller number: it
// takes every claim about the site away.
import type { StructureNode } from '@litljomi/cms-schema';
import { t } from '@/i18n/is';
import { formatDate, formatDayMonth, formatTime, reykjavikParts, type ReykjavikParts } from '@/lib/icelandic-date';
import type { BadgeTone } from '@/ui/StatusBadge';
import { displayState, type DisplayState, type PublicationStatusRow, type RequestStatus } from './publish/status';
import { navSections, type NavItem } from './structure';

/** A read that succeeded, or failed with its code only (never the database's message). */
export type Read<T> = { ok: true; value: T } | { ok: false; code: string };

/** The columns of `api.publication_status` the overview reads: what `displayState` needs for a state's tone, what `summarizeStatus` uses, and which request it is (activity.ts). */
export const OVERVIEW_STATUS_FIELDS = [
  'request_id',
  'entry_id',
  'action',
  'status',
  'requested_at',
  'release_status',
  'omitted',
  'site_count',
  'sites_notified',
  'sites_live_ok',
  'sites_not_confirmed',
  'retries_exhausted',
  'live_retrying',
  'latest_action',
  'nothing_checked',
  'sites_check_pending',
  'sites_check_unconfirmed',
  'content_requested_at',
  'content_proof',
] as const satisfies readonly (keyof PublicationStatusRow)[];

export type OverviewStatusRow = Pick<PublicationStatusRow, (typeof OVERVIEW_STATUS_FIELDS)[number]>;

export type EntryStatus = keyof typeof t.entries.statuses;

/** One entry as the recent list and the Síður card show it. */
export type OverviewEntry = {
  id: string;
  type: string;
  title: string | null;
  status: EntryStatus;
  updated_at: string;
  /** For the entry's address (editor/entry-url.ts); without them the address is the id. */
  slug?: string | null;
  first_published_at?: string | null;
  archived_at?: string | null;
  /** Who last saved the draft; null when no editor's session wrote it. */
  updated_by?: string | null;
  /** For a publish from the start page: the draft version to publish, and the one that is published. */
  draft_version?: number;
  published_draft_version?: number | null;
};

/** The active site: `url` is null when its base URL cannot be linked to. It still counts as a site. */
export type OverviewSite = { url: string | null };

export type StatusSummary = {
  /** Entries whose latest publish every active site has confirmed. */
  proven: ReadonlySet<string>;
  /** Entries whose latest request proves nothing and says why: on its way, gone wrong, or with no site to prove it on. */
  unproven: ReadonlyMap<string, DisplayState>;
  /**
   * Of `unproven`, the entries pending only on the sweep's own check (`reconciling`): a later release's
   * content (stage 2b) or a site connected later. Nothing waits to be published for them.
   */
  reconciling: ReadonlySet<string>;
  /** An entry's latest request went wrong, or a site did not confirm it, retried or not. */
  failed: boolean;
  /** A publish an unpublish cancelled was counted. Its row can stand in front of a withdrawal never confirmed. */
  cancelledPublish: boolean;
  /** The newest publish among proven rows: a send again proves its entry and is no publication. */
  lastPublished: string | null;
};

export type Band = {
  heading: string;
  /** "Í loftinu": green, so only with proof and no failure. */
  tag: boolean;
  lastPublished: string | null;
  viewChanges: boolean;
  siteUrl: string | null;
};

type BandReads = { site: Read<OverviewSite | null>; changed: Read<string[]>; status: Read<StatusSummary> };

/** The rest of a `PublicationStatusRow`: never read. `error` and `missing_assets` only name a failure in detail; without them `displayState` gives the same tone. */
const UNREAD: Omit<PublicationStatusRow, keyof OverviewStatusRow> = {
  tenant_id: '',
  error: null,
  release_number: null,
  missing_assets: null,
  latest_request_id: '',
};

/** The §7.4 state of a row as the overview reads it: its tone, and its label but for a refusal's details. */
export const statusOf = (row: OverviewStatusRow): DisplayState => displayState({ ...row, ...UNREAD });

/** The requests that ended with nothing on its way. Any other status keeps counting, one this file does not know included. */
const ENDED_STATUSES: ReadonlySet<RequestStatus> = new Set<RequestStatus>(['failed_validation', 'failed', 'rejected', 'superseded']);

const STATUS_TONE: Record<EntryStatus, BadgeTone> = { published: 'ok', changed: 'warning', archived: 'hollow', draft: 'neutral' };

/** The start page's trash warning: entries deleted for good within this many days (tenant-overview.ts reads them). */
export const TRASH_WARNING_DAYS = 7;

/** Icelandic agreement: 1, 21, 31 … take the singular, 11 does not. */
export const isSingular = (n: number): boolean => n % 10 === 1 && n % 100 !== 11;

export const waitingHeading = (n: number): string =>
  (isSingular(n) ? t.overview.waitingOne : t.overview.waitingMany).replace('{n}', String(n));

/** The start page's nudge: how many images have no alt text. */
export const altMissingLine = (n: number): string => (isSingular(n) ? t.overview.altMissingOne : t.overview.altMissingMany).replace('{n}', String(n));

/** The list types and the singleton types of the structure, each in declared order. */
export function overviewTypes(structure: StructureNode[]): { list: NavItem[]; singletons: NavItem[] } {
  const items = navSections(structure).flatMap((section) => section.items);
  return { list: items.filter((item) => !item.singleton), singletons: items.filter((item) => item.singleton) };
}

/** `?breytingar=1`: a search param can be anything, and only this exact value counts. */
export const parseChangesParam = (value: unknown): boolean => value === '1';

/** A website's address as it is shown: without the scheme and a closing slash. */
export const siteLabel = (url: string): string => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** The base URL when it is safe to link to: an http or https URL. */
export function usableSiteUrl(baseUrl: string): string | null {
  try {
    const { protocol } = new URL(baseUrl);
    return protocol === 'http:' || protocol === 'https:' ? baseUrl : null;
  } catch {
    return null;
  }
}

/**
 * Sorts the rows by what they prove. The one §7.4 derivation is `displayState`.
 *
 * `abandoned` holds the entries archived without ever being published. An ended request of one says
 * nothing about the site and can never be cleared, so it is left out. The rule stops at entries
 * never published: on an archived entry that was published once, a newer failed row can hide a
 * withdrawal that was never confirmed, so that row keeps counting and the band fails closed.
 */
export function summarizeStatus(rows: readonly OverviewStatusRow[], abandoned: ReadonlySet<string> = new Set()): StatusSummary {
  const proven = new Set<string>();
  const unproven = new Map<string, DisplayState>();
  const reconciling = new Set<string>();
  let failed = false;
  let cancelledPublish = false;
  let lastPublished: string | null = null;
  for (const row of rows) {
    if (abandoned.has(row.entry_id) && ENDED_STATUSES.has(row.status)) continue;
    const state = statusOf(row);
    if (row.action !== 'unpublish' && state.tone === 'ok') {
      proven.add(row.entry_id);
      const published = row.action === 'publish' ? row.requested_at : (row.content_requested_at ?? null);
      if (published !== null && (lastPublished === null || Date.parse(published) > Date.parse(lastPublished))) lastPublished = published;
    }
    if (state.tone === 'pending' || state.tone === 'error' || state.tone === 'warning') unproven.set(row.entry_id, state);
    if (state.tone === 'pending' && state.reconciling) reconciling.add(row.entry_id);
    // A check of an entry published before its site was connected is no failure (status.ts).
    if (state.tone === 'error' || (state.tone === 'pending' && !state.reconciling && row.sites_not_confirmed > 0)) failed = true;
    if (row.action === 'publish' && row.status === 'superseded' && state.tone === 'neutral') cancelledPublish = true;
  }
  return { proven, unproven, reconciling, failed, cancelledPublish, lastPublished };
}

/**
 * The entries that wait: with a request on its way or gone wrong first, then changed since their
 * publication, in `changed`'s order. Each once. "No site" does not wait, or n would grow by every
 * published entry; nor does an entry published before its site was connected while the sweep checks
 * it there (nothing is left to publish).
 */
export function waitingIds(changed: readonly string[], summary: StatusSummary): string[] {
  const unproven = [...summary.unproven]
    .filter(([, state]) => (state.tone === 'pending' && !state.reconciling) || state.tone === 'error')
    .map(([id]) => id);
  return [...new Set([...unproven, ...changed])];
}

/** Whether the band has reached "nothing proven, n = 0", the one place the two published counts decide. */
export function needsPublishedCount({ site, changed, status }: BandReads): boolean {
  if (!site.ok || !changed.ok || !status.ok || site.value === null) return false;
  return status.value.proven.size === 0 && status.value.reconciling.size === 0 && waitingIds(changed.value, status.value).length === 0;
}

/**
 * The band: its order is the point. A read that failed or was capped comes first, then no site,
 * and only then what the rows prove. "Engar breytingar bíða birtingar." needs an active site, every read,
 * nothing waiting, and a proven row or one the sweep is still proving (`reconciling`).
 */
export function deriveBand({
  site,
  changed,
  status,
  published,
  currentlyPublished,
}: BandReads & { published: Read<number> | null; currentlyPublished: Read<number> | null }): Band {
  const siteUrl = site.ok ? (site.value?.url ?? null) : null;
  const closed = { heading: t.publish.statusUnavailable, tag: false, lastPublished: null, viewChanges: false, siteUrl };
  if (!site.ok || !changed.ok || !status.ok || published?.ok === false || currentlyPublished?.ok === false) return closed;
  const n = waitingIds(changed.value, status.value).length;
  const viewChanges = n > 0;
  if (site.value === null) return { ...closed, heading: t.publish.noSite, viewChanges };
  const open = {
    tag: status.value.proven.size > 0 && !status.value.failed,
    lastPublished: status.value.lastPublished,
    viewChanges,
    siteUrl,
  };
  if (n > 0) return { ...open, heading: waitingHeading(n) };
  // Nothing waits. Proven rows, or rows the sweep is still proving (nothing to publish, nothing failed),
  // say so; only the proven ones give the tag.
  if (status.value.proven.size > 0 || status.value.reconciling.size > 0) return { ...open, heading: t.overview.upToDate };
  // Something is published and nothing proves it, or a count is missing: never reassure.
  if (!published || !currentlyPublished || currentlyPublished.value > 0) return closed;
  if (published.value === 0) return { ...open, heading: t.overview.nothingPublished };
  // A cancelled publish can hide a withdrawal never confirmed, so it may still be on the site (§7.4).
  return status.value.cancelledPublish ? closed : { ...open, heading: t.overview.nothingOnSite };
}

/**
 * What an entry's pill shows. An unproven request shows its own state, never "Birt", and the
 * `ok` tone needs that entry's proven row: a published entry without one is neutral, as it is when
 * the status read failed or was capped.
 */
export function entryPill(entry: Pick<OverviewEntry, 'id' | 'status'>, status: Read<StatusSummary>): { label: string; tone: BadgeTone } {
  const state = status.ok ? status.value.unproven.get(entry.id) : undefined;
  if (state) return { label: state.label, tone: state.tone };
  const label = t.entries.statuses[entry.status] ?? entry.status;
  if (entry.status === 'published' && !(status.ok && status.value.proven.has(entry.id))) return { label, tone: 'neutral' };
  return { label, tone: STATUS_TONE[entry.status] ?? 'neutral' };
}

/**
 * The start page's pills say a refusal in its short form, „Ekki hægt að birta“ (as the editor bar
 * on a phone does); the entry's own page says what to fix (Einar, 2026-12-14). Any other label is
 * as it is.
 */
export function compactPillLabel(label: string): string {
  return label.startsWith(t.publish.invalid) ? t.publish.invalid.replace(/:\s*$/, '') : label;
}

/** The calendar day of an instant in Reykjavík, as a day number, so days can be subtracted. */
const dayNumber = ({ year, month, day }: ReykjavikParts): number => Date.UTC(year, month - 1, day) / 86_400_000;

/** `í dag, 14:32`, `í gær, 16:20`, `2. nóv., 13:12`, or with the year when it is not `now`'s. */
export function formatOverviewTime(iso: string, now: Date): string {
  const date = new Date(iso);
  const then = reykjavikParts(date);
  const today = reykjavikParts(now);
  if (then === null || today === null) return '';
  const time = formatTime(date);
  const daysAgo = dayNumber(today) - dayNumber(then);
  if (daysAgo === 0) return `${t.overview.today}, ${time}`;
  if (daysAgo === 1) return `${t.overview.yesterday}, ${time}`;
  return `${(then.year === today.year ? formatDayMonth : formatDate)(date)}, ${time}`;
}
