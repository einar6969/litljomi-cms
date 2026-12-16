// The newest draft version this browser tab has saved or read of each entry, in memory: a page that
// comes back from Next.js's cache with an older one is out of date (form/CurrentEntryForm.tsx). It is
// no authority on the draft: the database's version check alone decides what a save may replace (§5.5).
const seen = new Map<string, number>();

export const lastSeenVersion = (entryId: string): number => seen.get(entryId) ?? 0;

export function noteVersion(entryId: string, version: number): void {
  if (version > lastSeenVersion(entryId)) seen.set(entryId, version);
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
