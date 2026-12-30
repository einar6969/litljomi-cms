import type { Note } from '../../people';
import { onSignOut } from '../../unsaved';

/** A note being written, or one of the reader's own being changed (`note`, as it was then). `failed`: why the last „Vista“ did not go through. */
export type Writing = { field: string | null; note: Note | null; text: string; remindOn: string; busy: boolean; failed: string | null; gone: boolean };
export type OpenNotes = ReadonlyMap<string, Writing>;
/** The notes as an entry's page knows them. `read` false: the last read of them failed, and these are those known before it. */
export type Known = { notes: readonly Note[]; read: boolean };

/** Its text or its day is another than it began with. An empty new one, or one that is only opened, is not. */
const unsaved = ({ note, text, remindOn }: Writing): boolean => text.trim() !== (note?.text ?? '').trim() || remindOn !== (note?.remind_on ?? '');

// The notes being written in this tab, by the editor and the entry they are of, so that one who goes to another page
// of the CMS and comes back finds them open as they were left. In memory alone: another editor's are never drawn, and
// what is typed is put in no storage. A note leaves as it is saved or given up, and all of them as the editor signs out.
const NONE: OpenNotes = new Map();
const open = new Map<string, OpenNotes>();
const drawing = new Set<() => void>();
let signedOut: (() => void) | null = null;
const knowing = new Map<string, Set<Learn>>();

export const openKey = (userId: string, entryId: string | null): string | null => (entryId === null ? null : `${userId} ${entryId}`);
export const noOpenNotes = (): OpenNotes => NONE;
export const openNotes = (key: string | null): OpenNotes => (key === null ? NONE : (open.get(key) ?? NONE));

export function watchOpenNotes(draw: () => void): () => void {
  drawing.add(draw);
  return () => void drawing.delete(draw);
}

/** The browser asks before the tab goes, as it does for a draft that isn't saved (editor/autosave.ts), and is listened to only meanwhile. */
const warn = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  // What older browsers ask by.
  event.returnValue = '';
};

export function setOpenNotes(key: string | null, change: (now: OpenNotes) => OpenNotes): void {
  if (key === null) return;
  const next = change(openNotes(key));
  if (next.size > 0) open.set(key, next);
  else open.delete(key);
  if ([...open.values()].some((notes) => [...notes.values()].some(unsaved))) window.addEventListener('beforeunload', warn);
  else window.removeEventListener('beforeunload', warn);
  // Listened for only while there is something to drop.
  if (open.size > 0) signedOut ??= onSignOut(forgetOpenNotes);
  else signedOut = (signedOut?.(), null);
  for (const draw of [...drawing]) draw();
}

/** The editor moved the entry to the trash: what they had unsaved on it goes with it, as the draft's does, and leaving asks nothing. */
export const dropOpenNotes = (userId: string, entryId: string): void => setOpenNotes(openKey(userId, entryId), noOpenNotes);

/** Every note being written, gone from the tab: the editor signed out, here or in another tab. */
export function forgetOpenNotes(): void {
  open.clear();
  signedOut = (signedOut?.(), null);
  window.removeEventListener('beforeunload', warn);
  for (const draw of [...drawing]) draw();
}

type Learn = (change: (known: Known) => Known) => void;
/** What an answer says of an entry's notes, for any other form of it than the one that asked, which may have been left and the entry opened again. */
export function tellNotes(key: string, change: (known: Known) => Known, asked: Learn): void {
  for (const learn of [...(knowing.get(key) ?? [])]) if (learn !== asked) learn(change);
}
export function learnNotes(key: string | null, learn: Learn): () => void {
  if (key === null) return () => undefined;
  const all = knowing.get(key) ?? new Set();
  knowing.set(key, all.add(learn));
  return () => {
    all.delete(learn);
    if (all.size === 0) knowing.delete(key);
  };
}
