// The entry list of a manually ordered type (A12; spec §5.1): what a move asks the database for and
// what the list shows after it. A move is always "this entry just before, or just after, that one"
// (api.move_entry), so it means the same in a filtered list, where only some entries are shown: the
// entries the list does not show keep their places.
//
// This file imports nothing from the app, so the list component and its tests share it.

export type Place = 'before' | 'after';

/** A move as api.move_entry takes it. */
export type Move = { entryId: string; targetId: string; place: Place };

/** `ids` with `entryId` moved just before or just after `targetId`; `ids` unchanged when either is missing or they are the same. */
export function applyMove(ids: readonly string[], { entryId, targetId, place }: Move): string[] {
  if (entryId === targetId || !ids.includes(entryId) || !ids.includes(targetId)) return [...ids];
  const rest = ids.filter((id) => id !== entryId);
  const at = rest.indexOf(targetId) + (place === 'after' ? 1 : 0);
  return [...rest.slice(0, at), entryId, ...rest.slice(at)];
}

/**
 * One place up (`-1`) or down (`1`) for the entry at `index`: before the entry above it, or after
 * the entry below it. Null at the top going up, at the bottom going down, or for an index outside
 * the list.
 */
export function stepMove(ids: readonly string[], index: number, step: -1 | 1): Move | null {
  const entryId = ids[index];
  const targetId = ids[index + step];
  if (entryId === undefined || targetId === undefined) return null;
  return { entryId, targetId, place: step === -1 ? 'before' : 'after' };
}

/**
 * The entry at `from` to the place `to` in the list it then is, as a drag in a grid ends (drag-order):
 * after the entry that stands there when it moves towards the last, before it towards the first. Null
 * for a place outside the list, and for its own.
 */
export function shiftMove(ids: readonly string[], from: number, to: number): Move | null {
  const entryId = ids[from];
  const targetId = ids[to];
  if (entryId === undefined || targetId === undefined || from === to) return null;
  return { entryId, targetId, place: to > from ? 'after' : 'before' };
}

/** The entry at `from` to the top („Færa efst“): one move, before the entry now first. Null for the first entry, and outside the list. */
export const topMove = (ids: readonly string[], from: number): Move | null => shiftMove(ids, from, 0);

/**
 * The entry at `from` to the numbered place `place`, counted from 1 („Færa í sæti…“): one move
 * relative to the entry that stands at that place now, after which the entry stands there itself.
 * Null for a place that is no whole number from 1 to the list's length, for the entry's own place,
 * and for an entry outside the list.
 *
 * The place means what it says only in the whole list in its own order: in a searched or filtered
 * list the rows' numbers are not the site's, so the list offers this only where nothing narrows it.
 */
export function placeMove(ids: readonly string[], from: number, place: number): Move | null {
  if (!Number.isInteger(place)) return null;
  return shiftMove(ids, from, place - 1);
}

/** A typed place: digits alone, a whole number from 1 to `count`. Null for anything else. */
export function parsePlace(text: string, count: number): number | null {
  const typed = text.trim();
  if (!/^[0-9]+$/.test(typed)) return null;
  const place = Number(typed);
  return place >= 1 && place <= count ? place : null;
}

/** Where a drop at `clientY` over a row lands: before it in its upper half, after it in its lower half. */
export function dropPlace(rowTop: number, rowHeight: number, clientY: number): Place {
  return clientY < rowTop + rowHeight / 2 ? 'before' : 'after';
}

/** True when the move changes nothing that the list shows. */
export const isNoMove = (ids: readonly string[], move: Move): boolean => {
  const next = applyMove(ids, move);
  return next.every((id, i) => id === ids[i]);
};
