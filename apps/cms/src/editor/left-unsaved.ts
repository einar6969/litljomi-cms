/**
 * That a form was left with something unsaved (WR-13; spec §5.5), to be said at the next visit. It holds
 * **no content**, only when, and which save was on its way: it lives in `localStorage`, which outlives the
 * tab and is every tab's, where an editor's text never goes (`unsaved.ts`). Under the user's ID and the
 * entry's, so it is never said to another account; signing out removes them all.
 *
 * A storage that is missing or refuses is no storage: nothing here may throw.
 */

/**
 * `version`: the draft version that the save on its way as the page was left would go over, when that save
 * held everything typed. Null: nothing that holds the last changes was on its way, so they are lost for sure.
 */
export type LeftUnsaved = { version: number | null; at: string };

export type LeftStore = {
  read: (entryId: string) => LeftUnsaved | null;
  write: (entryId: string, left: LeftUnsaved) => void;
  clear: (entryId: string) => void;
};

/** Every key this module writes starts with this, so sign-out can remove them all and nothing else. */
export const LEFT_KEY_PREFIX = 'litljomi-cms:left-unsaved:';

export const leftKey = (userId: string, entryId: string) => `${LEFT_KEY_PREFIX}${userId}:${entryId}`;

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function parse(raw: string | null): LeftUnsaved | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as { version?: unknown; at?: unknown } | null;
    const { version, at } = value ?? {};
    if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
    if (version !== null && !(typeof version === 'number' && Number.isInteger(version) && version >= 1)) return null;
    return { version, at };
  } catch {
    return null;
  }
}

/** `userId`'s marks over a `Storage` (the browser's `localStorage` by default). Without a user ID nothing is written or read. */
export function leftStore(userId: string, storage: Storage | null = browserStorage()): LeftStore {
  if (userId === '') storage = null;
  const quietly = <T>(work: () => T, otherwise: T): T => {
    try {
      return work();
    } catch {
      return otherwise;
    }
  };
  return {
    read: (entryId) => quietly(() => parse(storage?.getItem(leftKey(userId, entryId)) ?? null), null),
    write: (entryId, { version, at }) => quietly(() => storage?.setItem(leftKey(userId, entryId), JSON.stringify({ version, at })), undefined),
    clear: (entryId) => quietly(() => storage?.removeItem(leftKey(userId, entryId)), undefined),
  };
}

/**
 * Whether what the mark speaks of is missing from the draft the page has read: unless a save was on its way,
 * the draft is past the version it went over, and this same editor saved it last. Then it landed.
 */
export const isMissing = (left: LeftUnsaved, draft: { version: number; mine: boolean }): boolean => left.version === null || draft.version <= left.version || !draft.mine;

/** Removes every mark in the browser, of every user (sign-out). Other keys are left alone. */
export function clearLeftUnsaved(storage: Storage | null = browserStorage()): void {
  try {
    if (!storage) return;
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    for (const key of keys) if (key?.startsWith(LEFT_KEY_PREFIX)) storage.removeItem(key);
  } catch {
    // Nothing to do.
  }
}
