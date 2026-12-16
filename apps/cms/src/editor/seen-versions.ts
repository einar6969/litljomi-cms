// The newest draft version this browser tab has saved or read of each entry, in memory: a page that
// comes back from Next.js's cache with an older one is out of date (form/CurrentEntryForm.tsx). It is
// no authority on the draft: the database's version check alone decides what a save may replace (§5.5).
const seen = new Map<string, number>();

export const lastSeenVersion = (entryId: string): number => seen.get(entryId) ?? 0;

export function noteVersion(entryId: string, version: number): void {
  if (version > lastSeenVersion(entryId)) seen.set(entryId, version);
}
