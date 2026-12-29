// A new entry's form, before there is an entry (WR-12; spec §5.5): `/t/<tenant>/<type>/_new`. Opening it makes
// nothing. The first save makes the entry, and the address becomes the entry's own under the open form.
import { lastNavigation } from '@/lib/navigating';
import { randomId } from '@/lib/random-id';

/** The last part of its address. No slug has an underscore, so it is no entry's. */
export const NEW_KEY = '_new';

export const newEntryHref = (tenantSlug: string, type: string): string => `/t/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(type)}/${NEW_KEY}`;

/**
 * The query that tells one new entry's page from the next: random, so that it is never one the tab has had
 * before, also after a full page load. A page asked for without it is sent on to one of its own (the entry's
 * page), so every new form has one, and a reload of its address is the same form. It goes with the address once
 * the entry is made.
 */
export const ANOTHER_PARAM = 'n';
export const isAnother = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,64}$/.test(value);
/**
 * A new entry's address with its own query already. For a way there that may start from an entry just made in
 * such a form (the search): under its own address that page is still `_new` to Next.js, which would leave the
 * form as it is and change the address alone.
 */
export const anotherNewHref = (tenantSlug: string, type: string): string => `${newEntryHref(tenantSlug, type)}?${ANOTHER_PARAM}=${randomId()}`;

/**
 * Where the tab keeps what is written in one until it is saved (unsaved.ts), and what a save on its way is known
 * by. Each form's own (`another`): what is written in one new form is never offered in another, or saved by it.
 */
export const newSlot = (tenantId: string, type: string, another: string): string => `new:${tenantId}:${type}:${another}`;

// The entries this browser tab has made, by the page each was written in. Next.js keeps the page as the server
// made it, empty, and Back or Forward brings it back: it then leads to its entry, never to an empty form.
const made = new Map<string, string>();
export const noteMade = (pageId: string, entryId: string): void => void made.set(pageId, entryId);
export const madeFrom = (pageId: string): string | undefined => made.get(pageId);

/**
 * The place in the browser's history that is open now, which keeps its key though its address is changed: where
 * Next.js has read the page again, it has another id. Null where the browser has no Navigation API; the page's
 * id then says it alone. Not to be asked while a page renders: Next.js moves the history as it is shown.
 */
export const historyPlace = (): string | null => (window as { navigation?: { currentEntry?: { key?: string } | null } }).navigation?.currentEntry?.key ?? null;

/** How long a page asked for from the form may take before the address is changed after all. */
const LEAVING_MS = 10_000;

/**
 * Puts the entry's own address in place of the new page's, with the form, the focus and the text as they are.
 * `window.history.replaceState`, which Next.js follows. It would also drop a page Next.js is on its way to: an
 * editor who follows a link just as the entry is made would stay where they are. So while a navigation started
 * from this form has not arrived it waits; the form is then most likely gone (`here`), and nothing is changed.
 */
export function moveAddress(from: string, to: string, openedAt: number, here: () => boolean): void {
  if (!here() || window.location.pathname !== from) return;
  const left = lastNavigation();
  const wait = left > openedAt ? left + LEAVING_MS - Date.now() : 0;
  if (wait > 0) setTimeout(() => moveAddress(from, to, openedAt, here), wait);
  else window.history.replaceState(null, '', to);
}
