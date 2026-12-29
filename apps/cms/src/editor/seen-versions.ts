// The newest draft version this browser tab has saved or read of each entry, in memory: a page that
// comes back from Next.js's cache with an older one is out of date (form/CurrentEntryForm.tsx). It is
// no authority on the draft: the database's version check alone decides what a save may replace (§5.5).
const seen = new Map<string, number>();

export const lastSeenVersion = (entryId: string): number => seen.get(entryId) ?? 0;

export function noteVersion(entryId: string, version: number): void {
  if (version > lastSeenVersion(entryId)) seen.set(entryId, version);
}

/** One key an entry in the tab's `sessionStorage`: a version number, never content. */
export const SAVED_KEY_PREFIX = 'litljomi-cms:saved-version:';

/** The tab's storage, for as long as `work` takes; one that is missing or refuses is none, and nothing here may throw. */
function inTab<T>(work: (storage: Storage) => T): T | undefined {
  try {
    return typeof window === 'undefined' ? undefined : work(window.sessionStorage);
  } catch {
    return undefined;
  }
}

/**
 * A save of this tab's was answered: the draft is at this version or a later one. Kept in the tab as well, for the
 * page a reload brings: that one may have been read just before the save landed, while the page that sent it
 * still heard the answer and put its copy of the text away (§5.5).
 */
export function noteSavedVersion(entryId: string, version: number): void {
  noteVersion(entryId, version);
  inTab((storage) => storage.setItem(SAVED_KEY_PREFIX + entryId, String(version)));
}

/**
 * The newest version this tab has seen, with what it kept from the page before. That is taken out of the tab as it
 * is read, so it asks for one new reading at most: should the server really hold an older draft (a database
 * restored from a backup), the page opens on it at the next load.
 */
export function recallSavedVersion(entryId: string): number {
  inTab((storage) => {
    const kept = Number(storage.getItem(SAVED_KEY_PREFIX + entryId));
    storage.removeItem(SAVED_KEY_PREFIX + entryId);
    if (Number.isInteger(kept)) noteVersion(entryId, kept);
  });
  return lastSeenVersion(entryId);
}

/** Every entry's, at sign-out. */
export function clearSavedVersions(): void {
  inTab((storage) => {
    for (const key of Array.from({ length: storage.length }, (_, i) => storage.key(i))) if (key?.startsWith(SAVED_KEY_PREFIX)) storage.removeItem(key);
  });
}

const saves = new Map<string, Promise<unknown>>();

/** A save of the entry this browser tab has sent and not yet had an answer to, if any. */
export const saveOnItsWay = (entryId: string): Promise<unknown> | undefined => saves.get(entryId);

/** Remembers a save until it is answered, so that a page opened meanwhile knows its draft may be older. */
export function noteSave<T>(entryId: string, save: Promise<T>): Promise<T> {
  saves.set(entryId, save);
  const answered = () => {
    if (saves.get(entryId) === save) saves.delete(entryId);
  };
  save.then(answered, answered);
  return save;
}
