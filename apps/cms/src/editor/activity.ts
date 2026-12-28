// „Virkni“, the start page's diary (decision 111.5), with no I/O: which events share a line, where a
// page ends, and what a publication may claim of the site. The events are `api.tenant_activity`'s
// (editor/history.ts), newest first; editor/server/activity.ts reads them, and
// editor/server/activity-lines.ts puts them into words.
//
// - **A line** is one person's events of one kind on one Reykjavík day, all within an hour of its newest,
//   and stands where its newest event does. A withdrawal is always a line of its own, and publications of
//   an entry on either side of its withdrawal never share one.
// - **A page** ends after `ACTIVITY_PAGE` events, at the first point where no line can take another: an
//   hour after the newest event of every line, or midnight. So no line is cut, and a later page never
//   changes one already shown. Its cursor is the last event taken, left out of the lines or not.
// - **The first page** is a page like any other. The start page shows its first `ACTIVITY_LIMIT` lines and
//   holds the rest until „Sýna eldri“ is pressed, before it asks for the next page.
import { reykjavikParts } from '@/lib/icelandic-date';
import type { ActivityCursor, ActivityRow, ActivityRowKind } from './history';
import { statusOf, type OverviewStatusRow } from './overview';

/** The most lines the start page opens with. */
export const ACTIVITY_LIMIT = 12;
/** About how many events a page holds: it goes on from here to where no line is open. */
export const ACTIVITY_PAGE = 25;
/** With nothing this recent the start page says so, and shows what there is only when asked. */
export const ACTIVITY_DAYS = 30;
/** How many of a line's entries it opens to at first. */
export const ACTIVITY_OPENED = 8;

const HOUR = 3_600_000;

/** One line's events, newest first. `day`: „2026-12-17“ in Reykjavík. */
export type ActivityGroup = { day: string; kind: ActivityRowKind; actor: string | null; rows: ActivityRow[] };

function dayOf(at: string): string {
  const parts = reykjavikParts(new Date(at));
  return parts ? `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}` : '';
}

/** Takes events one by one, newest first, into their lines. */
function diary() {
  const groups: ActivityGroup[] = [];
  /** The line each person's events of a kind go to while they may, and the entries withdrawn since it took them. */
  const open = new Map<string, { group: ActivityGroup; withdrawn: Set<string> }>();
  /** The line that began last of those that can take more: when it is closed, all are. */
  let last: ActivityGroup | null = null;
  const takes = (group: ActivityGroup, row: ActivityRow) => group.day === dayOf(row.at) && Date.parse(group.rows[0]!.at) - Date.parse(row.at) <= HOUR;
  return {
    groups,
    /** No line could take an event as old as this one. */
    quietAt: (row: ActivityRow): boolean => last === null || !takes(last, row),
    add(row: ActivityRow): void {
      const begin = (): ActivityGroup => {
        const group = { day: dayOf(row.at), kind: row.kind, actor: row.actor, rows: [row] };
        groups.push(group);
        return group;
      };
      if (row.kind === 'withdrawn') {
        for (const { group, withdrawn } of open.values()) if (group.kind === 'published' && group.rows.some((r) => r.entry_id === row.entry_id)) withdrawn.add(row.entry_id ?? '');
        begin();
        return;
      }
      const who = `${row.kind}|${row.actor ?? ''}`;
      const current = open.get(who);
      if (current && takes(current.group, row) && !current.withdrawn.has(row.entry_id ?? '')) {
        current.group.rows.push(row);
        return;
      }
      last = begin();
      open.set(who, { group: last, withdrawn: new Set() });
    },
  };
}

/** The lines of these events (newest first), by their newest event. */
export function groupActivity(rows: readonly ActivityRow[]): ActivityGroup[] {
  const lines = diary();
  for (const row of rows) lines.add(row);
  return lines.groups;
}

/**
 * The page these events begin with, or null when it does not end within them and more must be read.
 * `complete`: nothing older is recorded. `omit`: the entries whose save is left out, since the page lists
 * them („Bíður þín“, the drafts); their other events are shown, and what is left out does not count.
 * `force`: the reading stops here, for an hour that never pauses. The page then ends with the last event
 * read, and only there may a line go on as another on the next page.
 */
export function takePage(
  rows: readonly ActivityRow[],
  { complete, omit, size = ACTIVITY_PAGE, force = false }: { complete: boolean; omit: ReadonlySet<string>; size?: number; force?: boolean },
): { groups: ActivityGroup[]; next: ActivityCursor | null } | null {
  const shown = (row: ActivityRow) => !(row.kind === 'saved' && row.entry_id !== null && omit.has(row.entry_id));
  const cursor = ({ at, key }: ActivityRow): ActivityCursor => ({ at, key });
  const lines = diary();
  let taken = 0;
  for (const [i, row] of rows.entries()) {
    if (taken >= size && lines.quietAt(row)) return { groups: lines.groups, next: complete && !rows.slice(i).some(shown) ? null : cursor(rows[i - 1]!) };
    if (!shown(row)) continue;
    lines.add(row);
    taken += 1;
  }
  const end = rows.at(-1);
  if (complete || !end) return { groups: lines.groups, next: null };
  return force ? { groups: lines.groups, next: cursor(end) } : null;
}

/** What a publication may say of the site: proven there, on its way, not confirmed, or (null) nothing. */
export type PublicationState = 'proven' | 'onTheWay' | 'notConfirmed' | null;

/**
 * What this publication may claim. The entry's newest is `api.publication_status`'s to say, when its row
 * is about this very publication, or a send again of it: a row read before the publication was committed,
 * or a newer request that has reached no commit, says nothing of it. Any other is proven only by its own
 * confirmation. `status`: the rows by entry; null when they could not be read, and then nothing is claimed.
 */
export function publicationState(row: ActivityRow, status: ReadonlyMap<string, OverviewStatusRow> | null): PublicationState {
  if (status === null) return null;
  const now = row.latest && row.entry_id !== null ? status.get(row.entry_id) : undefined;
  const itsOwn =
    now?.status === 'committed' && (now.action === 'publish' ? row.key === `p:${now.request_id}` : now.action === 'redeliver' && Date.parse(row.at) <= Date.parse(now.requested_at));
  if (!now || !itsOwn) return row.confirmed_at !== null ? 'proven' : null;
  const state = statusOf(now);
  if (state.tone === 'ok') return 'proven';
  // A site that was asked and did not show it has not confirmed it, tried again or not.
  return state.tone === 'pending' && !now.live_retrying ? 'onTheWay' : 'notConfirmed';
}
