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
 * it (0.5.0). It holds no secret and opens nothing. A deploy of the site ends Next.js's draft mode in
 * every browser, and the pages then served are the published ones: by this cookie `CmsPreview` knows that
 * they stand in a preview's place. It lasts as Next.js's own draft-mode cookie does, until the browser
 * closes, and not only as long as the token: a preview that has expired must not turn into the published
 * site by a deploy either.
 *
 * On https its name begins with `__Host-`, which a browser takes only from the site's own host: no other host
 * under the same domain can say for it that a preview is open.
 */
export const PREVIEW_OPEN_COOKIE = 'cms-preview-open';
/** The cookie's name on a site served over https, or not. */
export const previewOpenCookie = (secure: boolean): string => (secure ? `__Host-${PREVIEW_OPEN_COOKIE}` : PREVIEW_OPEN_COOKIE);

/** Whether a `document.cookie` says that a preview is open, on a page served over https or not. */
export const previewIsOpen = (cookies: string, secure: boolean): boolean => cookies.split(/;\s*/).includes(`${previewOpenCookie(secure)}=1`);
