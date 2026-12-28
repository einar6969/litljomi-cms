// STUB until the lanes of Stage 7 are joined: the comparison lane's component replaces this file whole.
// Only the seam's props are real.
import type { HistoryItem } from '../history';
import type { FieldDescriptor } from './descriptors';

export type VersionComparisonProps = {
  tenantSlug: string;
  entryId: string;
  /** The version opened: a publication, never a withdrawal. */
  version: HistoryItem & { revision_id: string };
  /** The form's own fields, for their labels, kinds and options. */
  fields: readonly FieldDescriptor[];
  /** What the newest published version is on the site: proven, not proven (then it is called „Í nýjustu útgáfu, ekki staðfest á vef“), or the entry is withdrawn. */
  site: 'proven' | 'unproven' | 'withdrawn';
  /** Who last saved the draft, when they may be named (never the reader). */
  savedBy: string | null;
  /** Saves pending edits; false when they could not be saved. */
  settle: () => Promise<boolean>;
  /** An edit is typed or being saved now. */
  unsaved: boolean;
  /** The form can't save on top of what it has (a conflict, a lost session). */
  blocked: boolean;
  /** A publication of the entry is before its commit: restoring waits. */
  publishing: boolean;
  onBusyChange?: (busy: boolean) => void;
  /** After a restore; the default reopens the page with RESTORED_PARAM set to the version's id. */
  onRestored?: (revisionId: string) => void;
};

export function VersionComparison({ version }: VersionComparisonProps) {
  return <div data-testid="version-comparison" data-version={version.revision_id} />;
}
