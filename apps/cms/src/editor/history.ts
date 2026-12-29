// What `api.entry_history` and `api.tenant_activity` answer (20261228120000_history_reads.sql, and
// 20261230112000_history_on_site.sql for `seen_at`, `seen_own` and `held`, say what each value means; decision 111). Only types, so the page, the browser and the names'
// route read the same shape.
import type { PublicationStatusRow } from './publish/status';

/** Where the next page of a history starts. Both as the database wrote them: `at` has microseconds, which a `Date` would drop. */
export type HistoryCursor = { at: string; id: string };

/** A committed publication or withdrawal, newest first. */
export type HistoryItem = {
  /** The request's id. */
  id: string;
  action: 'publish' | 'unpublish';
  /** The version published; null for a withdrawal. */
  revision_id: string | null;
  at: string;
  /** The account that asked for it. */
  actor: string;
  /** The entry's publish pointer names this version. */
  published: boolean;
  first: boolean;
  /** The version before it was written at another schema version: `fields` is null. */
  schema_changed: boolean;
  /** The step just before it was a withdrawal. */
  after_withdrawal: boolean;
  /** The top-level fields that differ from the version before, by key: empty when identical, null for the first and across a schema version. */
  fields: string[] | null;
  /** The version a recorded restoration took it from, when the draft was published as restored. */
  restored_from: { revision_id: string; at: string } | null;
  /** When every site was seen to show this very publication; null without the evidence. */
  confirmed_at: string | null;
  /**
   * When every site was first seen to show this very publication, or, for a withdrawal, to have carried it
   * out; null without the evidence. Undefined from a database before 20261230112000: then nothing is known.
   */
  seen_at?: string | null;
  /**
   * `seen_at` is the item's own request's confirmation, within five minutes of its delivery: it says when the
   * change came. Not true: `seen_at` says only that it had come by then, and proves no end of what was before it.
   */
  seen_own?: boolean;
  /** A publication's: no release since, up to the entry's next step, left the entry out or served an older version of it. */
  held?: boolean | null;
};

/** The entry's last committed request, in `api.publication_status`'s columns: `displayState` and `isFinal` read it. */
export type HistorySite = PublicationStatusRow;

export type HistoryPage = {
  items: HistoryItem[];
  /** Null at the first publication. */
  next: HistoryCursor | null;
  site: HistorySite | null;
  draft: { version: number; saved_at: string; saved_by: string | null } | null;
};

/** The first read, and each „Sýna eldri“: the function's own bound. */
export const HISTORY_PAGE = 100;

export type ActivityCursor = { at: string; key: string };

export type ActivityRowKind = 'published' | 'withdrawn' | 'saved' | 'moved' | 'trashed' | 'untrashed' | 'details';

/** One event of the tenant's, newest first by (`at`, `key`). Read on the server only: `actor` may be Litljómi's. */
export type ActivityRow = {
  at: string;
  key: string;
  kind: ActivityRowKind;
  actor: string | null;
  entry_id: string | null;
  entry_type: string | null;
  /** The published version's title for a publication, else the draft's. */
  title: string | null;
  slug: string | null;
  first_published_at: string | null;
  archived_at: string | null;
  /** A publication's: nothing later was committed for the entry, so `publication_status` speaks of it. */
  latest: boolean | null;
  confirmed_at: string | null;
  asset_id: string | null;
  filename: string | null;
  mime: string | null;
  /** `details` only: which of a file's details changed (`focal_x`, `focal_y`, `default_alt`, `caption`, `credit`). */
  fields: string[] | null;
};
