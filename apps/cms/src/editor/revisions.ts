/** One published revision in an entry's history, as the entry page shows it (spec §5.5; plan M2-16). */
export type RevisionSummary = {
  id: string;
  /** When the worker committed it (the publication time), an ISO timestamp. */
  committedAt: string;
  /** The account that asked for the publication, and whether it is the one reading the history. */
  by: string;
  mine: boolean;
  /** The entry's publish pointer names this revision: it is what the site shows now. */
  current: boolean;
};

/** The search parameter the entry page is opened with after a restore, so it can say so. */
export const RESTORED_PARAM = 'restored';

/** Enough for an entry's history on one screen; older revisions stay in the database. */
export const HISTORY_LIMIT = 50;

/** The columns of `api.revision_list` the history reads. */
export const HISTORY_COLUMNS = 'id, committed_at, requested_by, is_published';

export type HistoryRow = { id: string; committed_at: string; requested_by: string; is_published: boolean };

/** A row of `api.revision_list` as the history shows it; "mine" is whether `userId` asked for it. */
export const toSummary = (r: HistoryRow, userId: string): RevisionSummary => ({ id: r.id, committedAt: r.committed_at, by: r.requested_by, mine: r.requested_by === userId, current: r.is_published });

/**
 * An account that published a revision in the history and edits the tenant now, as
 * privileged/editors names it: its own name (null without one), or `litljomi` for an account marked as
 * Litljómi's, whose name is not given. Never an address.
 */
export type Publisher = { id: string; name: string | null; litljomi: boolean };
