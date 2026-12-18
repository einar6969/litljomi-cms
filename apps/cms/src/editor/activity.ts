// The start page's timeline (Einar, 2026-12-18), with no I/O: what happened, to which entry, by
// whom and when, from what the database can establish without an event log.
//
// - A publication: a revision whose release was delivered (`api.revision_list.delivered`), by the
//   editor who asked for it (`requested_by`), at its commit. Never a request.
// - A save: an entry's latest save (`api.entry_list.updated_at`, `updated_by`), only while the saved
//   draft is not on the site (status `changed` or `draft`). Who saved is null when no editor's
//   session wrote the draft (an import, the CLI's draft migration): the row then names nobody.
// - A trash: an entry put in the trash (`api.trash_list`), by whom and when.
//
// Each entry appears once on the page: an entry the start page lists above (what waits, an
// unfinished draft) is left out, and so is an older event of the same kind by the same person on
// the same entry. Unpublishing, restoring, moving and creating are not shown: none of them can be
// attributed without the audit log, and nothing here guesses.
import { reykjavikParts, type ReykjavikParts } from '@/lib/icelandic-date';

export type ActivityKind = 'published' | 'saved' | 'trashed';

/** Where an entry's editor address is made from (editor/entry-url.ts), and how the row names it. */
export type ActivityEntry = {
  id: string;
  type: string;
  title: string | null;
  slug?: string | null;
  first_published_at?: string | null;
  archived_at?: string | null;
};

export type ActivityEvent = {
  kind: ActivityKind;
  at: string;
  /** Who did it; null when nobody can be named. */
  actor: string | null;
  entry: ActivityEntry;
};

export type ActivityDay = { key: string; events: ActivityEvent[] };

export type PublicationRow = {
  entry_id: string;
  title: string | null;
  requested_by: string;
  committed_at: string;
  type: string;
  slug: string | null;
  archived_at: string | null;
};

export type SaveRow = {
  id: string;
  type: string;
  title: string | null;
  status: string;
  updated_at: string;
  updated_by: string | null;
  slug: string | null;
  first_published_at: string | null;
  archived_at: string | null;
};

export type TrashRow = { id: string; type: string; title: string | null; trashed_at: string; trashed_by: string | null };

/** How far back the timeline looks, and how many rows it shows at most. */
export const ACTIVITY_DAYS = 30;
export const ACTIVITY_LIMIT = 12;

const dayKey = ({ year, month, day }: ReykjavikParts): string =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/**
 * The timeline, newest first, grouped by Reykjavík day. `exclude` holds the entries the page lists
 * elsewhere; `since` is the earliest instant shown; `limit` the most rows.
 */
export function buildActivity(
  { publications, saves, trash }: { publications: readonly PublicationRow[]; saves: readonly SaveRow[]; trash: readonly TrashRow[] },
  { exclude = new Set<string>(), since, limit = ACTIVITY_LIMIT }: { exclude?: ReadonlySet<string>; since: Date; limit?: number },
): ActivityDay[] {
  const events: ActivityEvent[] = [];
  for (const p of publications) {
    events.push({
      kind: 'published',
      at: p.committed_at,
      actor: p.requested_by,
      // The address of what is published: the slug is locked once published, the title the revision's.
      entry: { id: p.entry_id, type: p.type, title: p.title, slug: p.slug, first_published_at: p.committed_at, archived_at: p.archived_at },
    });
  }
  for (const s of saves) {
    if (s.archived_at || (s.status !== 'changed' && s.status !== 'draft')) continue;
    events.push({ kind: 'saved', at: s.updated_at, actor: s.updated_by, entry: s });
  }
  for (const r of trash) {
    events.push({ kind: 'trashed', at: r.trashed_at, actor: r.trashed_by, entry: { id: r.id, type: r.type, title: r.title, archived_at: r.trashed_at } });
  }
  const floor = since.getTime();
  const sorted = events
    .filter((e) => !exclude.has(e.entry.id) && Date.parse(e.at) >= floor)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.entry.id.localeCompare(b.entry.id));

  // One row per entry, kind, person and day: the newest stands for the rest.
  const seen = new Set<string>();
  const days: ActivityDay[] = [];
  let shown = 0;
  for (const event of sorted) {
    if (shown >= limit) break;
    const parts = reykjavikParts(new Date(event.at));
    if (parts === null) continue;
    const key = dayKey(parts);
    const once = `${key}|${event.entry.id}|${event.kind}|${event.actor ?? ''}`;
    if (seen.has(once)) continue;
    seen.add(once);
    const day = days.at(-1);
    if (day && day.key === key) day.events.push(event);
    else days.push({ key, events: [event] });
    shown += 1;
  }
  return days;
}

/** Every person the timeline names, for one lookup of their names. */
export const activityActors = (days: readonly ActivityDay[]): string[] => [
  ...new Set(days.flatMap((d) => d.events.map((e) => e.actor)).filter((a): a is string => a !== null)),
];
