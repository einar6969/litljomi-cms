/**
 * What the site's preview route and the browser both need to know (no Node.js import here).
 */

/**
 * Where a preview that can't be shown goes: the site's preview route, which every site has at
 * `/api/cms/preview`. The site passes it to its own `redirect()` (`CmsPreviewOptions.ended`), and
 * `CmsPreview` goes there itself.
 */
export const PREVIEW_ENDED_PATH = '/api/cms/preview?ended=1';
/** The way out of a preview: draft mode off, the preview's cookies deleted, and on to the home page. */
export const PREVIEW_END_PATH = '/api/cms/preview?end=1';

/**
 * A cookie the page's script can read, which says that this browser has opened a preview and has not left
 * it (0.5.0), and which one (0.5.1): the id the token names, the entry's or that of a link somebody was sent. It is
 * no secret and opens nothing. The preview route sets it with the token, in one answer, so what it says is always what
 * the site's pages are read with. A deploy of the site ends Next.js's draft mode in every browser, and the pages then
 * served are the published ones: by this cookie `CmsPreview` knows that they stand in a preview's place. It lasts as
 * Next.js's own draft-mode cookie does, until the browser closes, and not only as long as the token: a preview that
 * has expired must not turn into the published site by a deploy either.
 *
 * On https its name begins with `__Host-`, which a browser takes only from the site's own host: no other host
 * under the same domain can say for it that a preview is open.
 */
export const PREVIEW_OPEN_COOKIE = 'cms-preview-open';
/** The cookie's name on a site served over https, or not. */
export const previewOpenCookie = (secure: boolean): string => (secure ? `__Host-${PREVIEW_OPEN_COOKIE}` : PREVIEW_OPEN_COOKIE);

/** The preview a `document.cookie` says is open, on a page served over https or not: its id, `1` from SDK 0.5.0, or null. */
export function openedPreview(cookies: string, secure: boolean): string | null {
  const name = `${previewOpenCookie(secure)}=`;
  return cookies.split(/;\s*/).find((cookie) => cookie.startsWith(name))?.slice(name.length) || null;
}

/** Whether that names a preview. */
export const isPreviewId = (value: string): boolean => /^[0-9a-f-]{36}$/.test(value);

/**
 * A browser holds one preview of a site, the last one it opened, and every tab is served that one. A tab that showed
 * another would then show that entry's published page as if it were the preview (0.5.1). So the preview route says in
 * the address it leads to what was opened there, and the tab remembers it (`preview-tab.ts`).
 *
 * In the fragment: the tab that was opened is the only one that sees it, and no server, log or `Referer` is given it.
 * A fragment the path has of its own is kept before it.
 */
const PREVIEW_MARK = 'cms-preview';
const MARKED = new RegExp(`[#&]${PREVIEW_MARK}=([0-9a-f-]{36})$`);

export const withPreviewMark = (path: string, openedFor: string): string => `${path}${path.includes('#') ? '&' : '#'}${PREVIEW_MARK}=${openedFor}`;

/** What a `location.hash` says was opened, and the fragment without it; null when it says nothing. */
export function readPreviewMark(hash: string): { openedFor: string; rest: string } | null {
  const found = MARKED.exec(hash);
  return found ? { openedFor: found[1]!, rest: hash.slice(0, found.index) } : null;
}
