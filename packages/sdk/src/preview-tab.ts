import { readPreviewMark } from './preview-cookie.ts';

/**
 * Which preview this tab shows (0.5.1), so that a tab doesn't turn into another one's: the browser holds a single
 * preview per site, the last one opened in any of its tabs. Kept in `sessionStorage`, which is the tab's own.
 * A browser that keeps nothing there never ends a preview by it.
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

/** Takes the mark out of the address, so that a reload, a bookmark or a copy of it doesn't say that a preview was opened. */
function takeOffMark(): void {
  const mark = readPreviewMark(window.location.hash);
  if (mark === null) return;
  // Without a state of our own: Next.js, whose own `replaceState` this is by now, keeps its state and learns the address.
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${mark.rest}`);
  // The browser looked for a place named by the whole fragment.
  if (mark.rest !== '') document.getElementById(mark.rest.slice(1))?.scrollIntoView();
}

/**
 * The page shows the preview `openedFor`. True when this tab is of another one: it showed another, and nobody has
 * opened this one in it. The preview route's mark says that somebody has.
 */
export function isOfAnotherPreview(openedFor: string): boolean {
  const mark = readPreviewMark(window.location.hash);
  if (mark !== null) {
    remember(mark.openedFor);
    // After the effects of the page's other parts: Next.js takes over `replaceState` in one of them.
    setTimeout(takeOffMark, 0);
  }
  const before = mark?.openedFor ?? known();
  if (before === null) remember(openedFor);
  return before !== null && before !== openedFor;
}

/** The preview has been left: this tab is a visitor's, and the next preview it meets is not another one. */
export const forgetPreview = (): void => remember(null);
