// Where a change to shared state is on its way to the site (decision 107, stage 6; spec §7.1, §7.4):
// a file's details after a save in its panel (Direction I, the line), its card's badge (variant 2), the
// entries in its „Notkun“, and a hand-ordered list's new order. No I/O: the state is read by
// `api.asset_publication` and `api.type_order_publication` (20261228100000_stage6_reads.sql), which
// decide it from versions and proofs; this file only says what each state shows. Success is never
// shown before its proof (§7.4): every unknown here is "on its way", never "on the site".
import { t } from '@/i18n/is';
import { formatTime } from '@/lib/icelandic-date';
import type { BadgeTone } from '@/ui/StatusBadge';
import type { Read, StatusSummary } from '../overview';
import { usageState } from './usage-state';

/** One row of `api.asset_publication` or `api.type_order_publication`, as the browser reads it. */
export type PublicationRow = {
  version: number;
  /** The state is about a site: the file is used by a published entry, the tenant has an active site. */
  tracked: boolean;
  /**
   * On its way, not seen in time, or `unchecked`: read by a delivered release but confirmed by no page
   * (only nothing_checked proofs, or nothing it changed shows the file), which claims nothing. Null is
   * on the site, and only after a real confirmation.
   */
  state: 'pending' | 'problem' | 'unchecked' | null;
  changed_at: string | null;
  /** The delivery of the first release that read the change; null while none has. */
  read_at: string | null;
  confirmed_at: string | null;
};

export type FileRow = PublicationRow & { asset_id: string };
export type OrderRow = PublicationRow & { type: string };

/**
 * Told by a file's panel after its save or undo (a window event, `detail.assetId`), so the library's
 * cards read their badges again at once.
 */
export const DETAILS_SAVED_EVENT = 'cms:asset-details-saved';

/** The columns both functions return, in the order the browser selects them. */
export const PUBLICATION_COLUMNS = 'version, tracked, state, changed_at, read_at, confirmed_at';

/**
 * What the line after a save says: the save alone („Vistað“), on its way, on the site (at a time), or
 * not seen there five minutes after the change.
 */
export type Line = { kind: 'saved' } | { kind: 'pending' } | { kind: 'arrived'; at: string | null } | { kind: 'late' };

/**
 * The line after this panel's own save (or undo) that produced `version` (null: it changed nothing).
 * `row` is the latest read of the file's state, `undefined` before one answered or when the last
 * failed; `tracked` is what the panel last knew of the file (its read when it opened). Off (`enabled`
 * false: the tenant's automatic releases are off, or could not be read) it is the save alone, as
 * before stage 6.
 *
 * - No change, or a file nothing on the site uses: the save alone.
 * - No read yet, or a read of a version below the save's (from before it): on its way.
 * - Otherwise the read's state; null is on the site, and only then. `unchecked` (no page confirmed it)
 *   is the save alone: nothing is claimed of the site (§7.4).
 */
export function saveLine(version: number | null, row: PublicationRow | undefined, { enabled, tracked }: { enabled: boolean; tracked: boolean }): Line {
  if (!enabled || version === null) return { kind: 'saved' };
  if (row === undefined || row.version < version) return tracked ? { kind: 'pending' } : { kind: 'saved' };
  if (!row.tracked || row.state === 'unchecked') return { kind: 'saved' };
  if (row.state === 'pending') return { kind: 'pending' };
  if (row.state === 'problem') return { kind: 'late' };
  return { kind: 'arrived', at: row.confirmed_at };
}

/** Whether a line still waits for the site, so the panel keeps reading. A late one may still arrive. */
export const lineWaits = (line: Line): boolean => line.kind === 'pending' || line.kind === 'late';

/** „Komið á vefinn“'s time, „kl. 09:32“, or nothing when the time is unknown or unreadable. */
export function arrivedAt(at: string | null): string {
  if (at === null) return '';
  const time = formatTime(new Date(at));
  return time === '' ? '' : t.library.publication.at.replace('{time}', time);
}

/** A card's badge (variant 2): on its way, or a problem; nothing otherwise, and no lasting status. */
export type Badge = 'pending' | 'problem' | null;

export function badgeOf(row: PublicationRow | undefined): Badge {
  if (row === undefined || !row.tracked) return null;
  return row.state === 'pending' || row.state === 'problem' ? row.state : null;
}

/**
 * The pill of one entry in a file's „Notkun“. A use in a draft only is „Í uppkasti“. A published use:
 * „Á leiðinni“ while the file's change is not yet read by a delivered release (it is then on its way
 * for every entry that shows it); afterwards, the entry's own state (`proof`, from
 * `api.publication_status`, read again while the change is on its way), where a later release's
 * content not proven yet (`reconciling`) is „Á leiðinni“, and „Á vefnum“ only for a publish proven
 * live. Any other state is the entry's own, as the start page shows it.
 */
export function usagePill(
  { entry_id, in_published }: { entry_id: string; in_published: boolean },
  file: PublicationRow | undefined,
  proof: Read<StatusSummary>,
): { label: string; tone: BadgeTone } {
  if (!in_published) return { label: t.library.usage.draft, tone: 'neutral' };
  if (file !== undefined && file.tracked && (file.state === 'pending' || file.state === 'problem') && file.read_at === null) return { label: t.library.usage.pending, tone: 'pending' };
  if (proof.ok && proof.value.reconciling.has(entry_id)) return { label: t.library.usage.pending, tone: 'pending' };
  return usageState({ entry_id, in_draft: false, in_published }, proof);
}

/** What a hand-ordered list's move line adds: on its way, on the site, or not seen there in time. */
export type OrderStep = 'pending' | 'arrived' | 'late' | null;

/**
 * The step after a move that produced a new order of the type (a published entry moved). `row` is the
 * latest read of the type's order state made after the move (so its version is the move's or a later
 * one); undefined while there is none, or the last read failed: on its way.
 */
export function orderStep(row: PublicationRow | undefined): OrderStep {
  if (row === undefined) return 'pending';
  if (!row.tracked || row.state === 'unchecked') return null;
  if (row.state === 'pending') return 'pending';
  if (row.state === 'problem') return 'late';
  return 'arrived';
}
