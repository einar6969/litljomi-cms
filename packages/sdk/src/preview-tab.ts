import { isPreviewId, openedPreview, readPreviewMark } from './preview-cookie.ts';

/**
 * Which preview this tab shows (0.5.1), so that a tab doesn't turn into another one's. The browser holds a single
 * preview per site, the last one opened in any of its tabs, and the cookie the preview route sets with the token
 * says which (`openedPreview`). What the tab itself showed is kept in `sessionStorage`, which is the tab's own, and
 * in the state of each entry of its history. A browser that keeps nothing for the tab knows by the history alone: a new
 * address loaded in an older tab is then the newer preview's, and the bar says that the page shows nothing of it
 * (`useDraftHere`).
 */
const SLOT = 'cms-preview';

function known(): string | null {
  try {
    return window.sessionStorage.getItem(SLOT);
  } catch {
    return null;
  }
}

function remember(openedFor: string | null): void {
  try {
    if (openedFor === null) window.sessionStorage.removeItem(SLOT);
    else window.sessionStorage.setItem(SLOT, openedFor);
  } catch {
    // As before 0.5.1.
  }
}

/** The preview this entry of the tab's history was shown for: going back to it doesn't make it the newer one's. */
function shownHere(): string | null {
  const state = window.history.state as Record<string, unknown> | null;
  const value = typeof state === 'object' ? state?.[SLOT] : undefined;
  return typeof value === 'string' ? value : null;
}

/**
 * Notes in the history's entry what it is shown for, and takes the mark out of the address, so that a reload, a
 * bookmark or a copy of it doesn't say that a preview was opened. Again after each move within the site: Next.js keeps
 * the address a page was first loaded at, and a link back to it brings the mark with it.
 */
function settle(openedFor: string | null): void {
  const mark = readPreviewMark(window.location.hash);
  if (mark === null && shownHere() === openedFor) return;
  try {
    const { [SLOT]: _before, ...state } = (window.history.state ?? {}) as Record<string, unknown>;
    if (openedFor !== null) state[SLOT] = openedFor;
    if (mark === null) return window.history.replaceState(state, '');
    // Without the state Next.js made: its own `replaceState`, which this is by now, then adds that itself and learns the address.
    window.history.replaceState(openedFor === null ? null : { [SLOT]: openedFor }, '', `${window.location.pathname}${window.location.search}${mark.rest}`);
  } catch {
    // A browser that takes no more changes for now: the next one has it.
    return;
  }
  // The browser looked for a place named by the whole fragment.
  if (mark.rest !== '') document.getElementById(mark.rest.slice(1))?.scrollIntoView();
}

/**
 * A page was loaded that shows the preview `openedFor`. True when this tab, or this entry of its history, is of
 * another one, and nobody has opened this one in it. The preview route's mark says that somebody has.
 */
function isOfAnother(openedFor: string): boolean {
  const here = shownHere();
  // In an entry that has been shown, a mark is an old one that came back.
  const mark = here === null ? readPreviewMark(window.location.hash) : null;
  if (mark !== null) remember(mark.openedFor);
  const before = mark?.openedFor ?? here ?? known();
  const another = before !== null && before !== openedFor;
  if (!another) remember(openedFor);
  return another;
}

/** The preview's own bar, put in the page or taken from it, which a slow connection may do late. What it draws is in its shadow. */
const isBar = (node: Node): boolean => node instanceof Element && node.hasAttribute('data-cms-preview');
const isOfTheSite = (record: MutationRecord): boolean => record.type !== 'childList' || [...record.addedNodes, ...record.removedNodes].some((node) => !isBar(node));

/** What an element shows that is not text: a draft may differ from the published page by a picture alone. Not `class` or `style`, which move by themselves. */
const SHOWN_BY = ['src', 'srcset', 'href', 'alt', 'title', 'poster', 'aria-label'];

const held = () => openedPreview(document.cookie, window.location.protocol === 'https:');

/** Whether the browser has a preview open, on a page that shows none. */
export const isPreviewOpen = (): boolean => held() !== null;

/** The preview has been left: this tab is a visitor's, and the next preview it meets is not another one. */
export function forgetPreview(): void {
  remember(null);
  if (shownHere() !== null) settle(null);
}

/** What takes the page away, and lets nothing of it be seen meanwhile. */
export type WayOut = { ended: () => void; again: () => void };

/** Well over the 10 s that a site's read of content may take, since asking again cancels a page on its way. */
export const TRY_AGAIN_MS = 30_000;

/**
 * The page goes, and what it holds is not seen until it has: that may be published text already. Not by `visibility`
 * alone, which an element of the site's may have set for itself. Asked for again while the page still stands: a
 * request may be lost, and a hidden page has nothing on it to press.
 */
export function takeAway(go: () => void): void {
  const { style } = document.documentElement;
  style.visibility = 'hidden';
  style.opacity = '0';
  go();
  setInterval(go, TRY_AGAIN_MS);
}

/**
 * Holds a page to the preview it was loaded for, for as long as it stands. The page may go on without being loaded:
 * a link of Next.js's, a search or a button draws new content in it, which the site reads with the preview the
 * browser holds **then**. So each time what the page holds changes, before it is painted, and before a link in it is
 * followed or a kept page is shown again, the cookie is asked: another preview, and this one has `ended`; none, for the
 * preview has been left, and the page is read `again`, as any visitor's.
 *
 * A page nobody touches stays as it is: what stands on it is still what it was opened for.
 * `openedFor`: undefined from a client that didn't say. Such a page is never another's.
 */
export function holdToPreview(openedFor: string | undefined, out: WayOut): () => void {
  if (openedFor !== undefined && isOfAnother(openedFor)) {
    out.ended();
    return () => {};
  }
  // A site whose cookie the page can't read is never read again for want of it.
  const readable = held() !== null;
  let over = false;
  const compare = (): boolean => {
    if (over) return true;
    const now = held();
    if (now === null) over = readable;
    else over = openedFor !== undefined && isPreviewId(now) && now !== openedFor;
    if (!over) {
      if (openedFor !== undefined) settle(openedFor);
      return false;
    }
    if (now === null) out.again();
    else out.ended();
    return true;
  };

  // After the effects of the page's other parts: Next.js takes over `replaceState` in one of them.
  const first = setTimeout(compare, 0);
  const changed = new MutationObserver((records) => void (records.some(isOfTheSite) && compare()));
  changed.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributeFilter: SHOWN_BY });
  // A link in the older tab opens the newer preview, in this tab or in a new one. The bar's own links are not the site's.
  const followed = (event: Event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (link === null || !compare()) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const kept = (event: PageTransitionEvent) => void (event.persisted && compare());
  const ways = ['click', 'auxclick', 'contextmenu'] as const;
  for (const way of ways) document.addEventListener(way, followed, true);
  window.addEventListener('pageshow', kept);
  return () => {
    clearTimeout(first);
    changed.disconnect();
    for (const way of ways) document.removeEventListener(way, followed, true);
    window.removeEventListener('pageshow', kept);
  };
}
