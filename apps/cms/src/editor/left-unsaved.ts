/**
 * That a form was left with something unsaved (WR-13; spec §5.5), to be said at the next visit, and only as
 * surely as it is known. It holds **no content**, only when, the draft version the form last knew and a digest of
 * what it held: it lives in `localStorage`, which outlives the tab and is every tab's, where an editor's text never
 * goes (`unsaved.ts`). Under the user's ID and the entry's, so it is never said to another account; signing out
 * removes them all.
 *
 * One editor may have an entry open in several tabs, so **each form has a note of its own** and clears no
 * other's: a save in one tab says nothing of what was typed in another. Whichever form opens the entry next
 * decides the notes there are (`decideLeft`) and clears those it has decided.
 *
 * A storage that is missing or refuses is no storage: nothing here may throw.
 */

/**
 * `form`: the random id of the form that was left. `base`: the last draft version the form knew the server held
 * and whose content it knew, from its page's load or its own answered save; null when it knew none, or when what
 * it held came from elsewhere (a copy the tab kept). `digest`: of the whole document that was typed (`digestOf`,
 * form/conflict.ts).
 */
export type LeftUnsaved = { form: string; base: number | null; at: string; digest: string };

export type LeftStore = {
  /** Every form's note on the entry. */
  read: (entryId: string) => LeftUnsaved[];
  write: (entryId: string, left: LeftUnsaved) => void;
  /** Takes away one form's note. */
  clear: (entryId: string, form: string) => void;
};

/** What is said at the next visit: `lost`, that it did not land; otherwise only that it is not known. */
export type LeftSaid = { at: string; lost: boolean };

/** How long a save may still be on its way after its page was left: until then nothing is decided. */
export const LEFT_WAIT_MS = 15_000;

/**
 * What the draft says of a note, as it was read since the entry was opened again (`sayLeft`, autosave.ts): never
 * as the page was rendered, which may be from before a save landed. `landed`: it holds exactly what was typed.
 * `wait`: a save may still be landing, so it is decided at the next visit. `lost`: the draft is still at `base`.
 * `unsure`: anything else: what was typed may have been saved and changed since, or been refused.
 *
 * **The invariant `lost` rests on:** it is said only of a form whose own document and what it knows the draft held
 * come from the same source, a page's load or its own answered save, and of a draft that a fresh read finds still
 * at that version. The form noted something because it held edits beyond that document, and nothing has been saved
 * since, so they are not there, whatever the server left out of what it stored. What was sent, and what a copy the
 * tab kept says of itself, proves nothing and gives no `base`.
 */
export function decideLeft(left: LeftUnsaved, draft: { version: number; digest: string | null }, now: number): 'landed' | 'wait' | 'lost' | 'unsure' {
  if (draft.digest === left.digest) return 'landed';
  const age = now - Date.parse(left.at);
  if (age >= 0 && age < LEFT_WAIT_MS) return 'wait';
  return left.base !== null && draft.version === left.base ? 'lost' : 'unsure';
}

/** Every key this module writes starts with this, so sign-out can remove them all and nothing else. */
export const LEFT_KEY_PREFIX = 'litljomi-cms:left-unsaved:';

export const leftKey = (userId: string, entryId: string, form: string) => `${LEFT_KEY_PREFIX}${userId}:${entryId}:${form}`;

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

const keysOf = (storage: Storage, prefix: string): string[] => Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key) => key?.startsWith(prefix) === true) as string[];

function parse(raw: string | null, form: string): LeftUnsaved | null {
  if (raw === null) return null;
  try {
    const { base, at, digest } = (JSON.parse(raw) ?? {}) as { base?: unknown; at?: unknown; digest?: unknown };
    if (typeof at !== 'string' || Number.isNaN(Date.parse(at)) || typeof digest !== 'string') return null;
    if (base !== null && !(typeof base === 'number' && Number.isInteger(base) && base >= 1)) return null;
    return { form, base, at, digest };
  } catch {
    return null;
  }
}

/** `userId`'s notes over a `Storage` (the browser's `localStorage` by default). Without a user ID nothing is written or read. */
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
    read: (entryId) =>
      quietly(() => {
        if (!storage) return [];
        const prefix = leftKey(userId, entryId, '');
        return keysOf(storage, prefix).flatMap((key) => parse(storage.getItem(key), key.slice(prefix.length)) ?? []);
      }, []),
    write: (entryId, { form, base, at, digest }) => quietly(() => storage?.setItem(leftKey(userId, entryId, form), JSON.stringify({ base, at, digest })), undefined),
    clear: (entryId, form) => quietly(() => storage?.removeItem(leftKey(userId, entryId, form)), undefined),
  };
}

/** Removes every note in the browser, of every user (sign-out). Other keys are left alone. */
export function clearLeftUnsaved(storage: Storage | null = browserStorage()): void {
  try {
    if (storage) for (const key of keysOf(storage, LEFT_KEY_PREFIX)) storage.removeItem(key);
  } catch {
    // Nothing to do.
  }
}
