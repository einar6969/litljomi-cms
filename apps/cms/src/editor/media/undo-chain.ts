// The undo beside a file's changed fields (decision 107, point 9; stage 6, Direction U2;
// docs/plans/publishing-architecture.md, section 3.7). No I/O.
//
// A panel keeps the chain of versions it produced itself: the file's details version when it opened,
// then each version a save (`api.save_asset_detail_fields`) or an undo (`api.restore_asset_details`)
// returned, with the five values (focal point, default alt text, caption, credit) as it last saved
// them. A field's undo puts back only that field's earlier value and sends the other fields as the
// panel last saved them, guarded by the latest version of the chain. The database applies it only
// while the file is at exactly that version (20261220170300_asset_undo.sql), so an undo never
// overwrites a later change by anyone: another editor's, or this editor's in another tab.
//
// **When the chain breaks, every undo goes.** A save that returns a version not exactly one above the
// chain's latest (somebody saved in between), or none (it changed nothing, so the file is at a version
// someone made, perhaps not this panel), or a version the panel never knew (its first read failed),
// means that the values the panel holds for the fields it did not save may not be the file's: the save
// writes only the fields named (`api.save_asset_detail_fields`), and the others are whatever the row
// held. A conflict on an undo means the same. The chain's version is then unknown, so nothing can be
// undone, until the panel has read the file again (its version first, then its values) and starts a
// chain from that read.
import type { FocalPoint } from './focal-point';

export type DetailField = 'focal' | 'alt' | 'caption' | 'credit';

/** The five details as saved: the focal point (both coordinates, or none) and three texts, null for none. */
export type Details = { focal: FocalPoint | null; alt: string | null; caption: string | null; credit: string | null };

export type UndoChain = {
  /** The latest version this panel produced or read; null when unknown (no undo can be offered). */
  version: number | null;
  /** The five values at that version, as this panel saved or read them. */
  saved: Details;
  /** Each field's value before its last change, for the fields whose undo stands. */
  undos: Partial<Details>;
};

export const DETAIL_FIELDS: readonly DetailField[] = ['focal', 'alt', 'caption', 'credit'];

const sameFocal = (a: FocalPoint | null, b: FocalPoint | null) => (a === null || b === null ? a === b : a.x === b.x && a.y === b.y);
const sameField = (field: DetailField, a: Details, b: Details) => (field === 'focal' ? sameFocal(a.focal, b.focal) : a[field] === b[field]);

/** The fields whose values differ. */
export const changedFields = (before: Details, after: Details): DetailField[] => DETAIL_FIELDS.filter((f) => !sameField(f, before, after));

/** A chain begun from a read: the file at `version` with `saved`, no undo. */
export const startChain = (version: number | null, saved: Details): UndoChain => ({ version, saved, undos: {} });

/**
 * After this panel's save, which returned `version` (null: it changed nothing) and wrote `written`, the
 * fields it named. Unbroken (exactly one above the chain's latest): the other fields are as the chain
 * holds them, each field the save changed gets its undo, to the value before this save, replacing an
 * earlier one; the others keep theirs. Broken: no undo at all, and the version unknown until a read.
 */
export function afterSave(chain: UndoChain, result: { version: number | null; written: Partial<Details> }): UndoChain {
  const saved: Details = { ...chain.saved, ...result.written };
  if (breaks(chain, result.version)) return startChain(null, saved);
  const undos: Partial<Details> = { ...chain.undos };
  for (const field of changedFields(chain.saved, saved)) (undos as Record<DetailField, unknown>)[field] = chain.saved[field];
  return { version: result.version, saved, undos };
}

/** Whether a save that returned `version` breaks the chain; the panel then reads the file again. */
export function breaks(chain: UndoChain, version: number | null): boolean {
  return version === null || chain.version === null || version !== chain.version + 1;
}

/** Whether a field's undo stands. */
export const canUndo = (chain: UndoChain, field: DetailField): boolean => chain.version !== null && Object.hasOwn(chain.undos, field);

/**
 * What a field's undo sends: the field's earlier value, every other field as the panel last saved it,
 * and the chain's latest version as the one the file must still be at. Null when no undo stands.
 */
export function restoreOf(chain: UndoChain, field: DetailField): { expectedVersion: number; values: Details } | null {
  if (!canUndo(chain, field) || chain.version === null) return null;
  return { expectedVersion: chain.version, values: { ...chain.saved, [field]: chain.undos[field] } };
}

/**
 * After a field's undo was applied and returned `version`: the field has its earlier value, its undo
 * is gone (no redo), and the others keep theirs. A restore that changed nothing returns the version it
 * was guarded by; one above it by more than one is never expected, and breaks the chain.
 */
export function afterRestore(chain: UndoChain, field: DetailField, version: number): UndoChain {
  const restored = restoreOf(chain, field);
  if (restored === null) return chain;
  const { [field]: _gone, ...undos } = chain.undos;
  if (version === restored.expectedVersion || version === restored.expectedVersion + 1) return { version, saved: restored.values, undos };
  return startChain(version, restored.values);
}

/** After an undo the database refused (`version_conflict`): nothing changed, and no undo stands until a read. */
export const afterConflict = (chain: UndoChain): UndoChain => startChain(null, chain.saved);
