import { previewOpenCookie, withPreviewMark } from './preview-cookie.ts';
import { MIN_PREVIEW_SECRET_LENGTH, isUsablePreviewSecret, verifyPreviewToken } from './preview-token.ts';

/**
 * Preview on the site (spec §7.5, plan M3-12). The editor's "Forskoða" sends the browser to the
 * site's preview route with a token from the CMS (`?token=…&path=…`). The route verifies the token
 * with the site's preview secret, enables Next.js draft mode, keeps the token in an HttpOnly cookie
 * for as long as it is valid, and redirects to the entry's path. In draft mode the SDK's client
 * reads from the CMS preview endpoint with that token (`createCmsClient`'s `preview` option).
 *
 * A preview that can't be shown (its token has expired, or the CMS refuses it) doesn't fail the site's
 * pages (0.4.0): the client sends the browser to PREVIEW_ENDED_PATH, where the same route says so on a
 * page of its own. Nothing is cleared until the editor leaves by that page's link, so every open tab
 * says the same and none shows published content in the preview's place.
 *
 * Nothing here depends on a Next.js version: the site passes its own `draftMode()`, `cookies()` and
 * `redirect()`.
 */

/** The cookie that carries the preview token while draft mode is on. */
export const PREVIEW_COOKIE = 'cms-preview';
/** The query parameter with the entry's path on the site (the module's `site.path`, spec §3.2). */
export const PREVIEW_PATH_PARAM = 'path';
/** The query parameter with the preview token. */
export const PREVIEW_TOKEN_PARAM = 'token';

const MAX_PATH_LENGTH = 2048;
const NO_STORE = { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' } as const;

/**
 * The secrets in a comma-separated list such as `CMS_PREVIEW_SECRETS` (two during rotation), each
 * trimmed. Throws, naming no secret, on an empty entry or one shorter than 32 characters
 * (`MIN_PREVIEW_SECRET_LENGTH`): a mistyped list is refused, not read as fewer secrets.
 */
export function parsePreviewSecrets(value: string): string[] {
  const list = value.split(',');
  return list.map((secret, i) => {
    const trimmed = secret.trim();
    if (trimmed === '') throw new Error(`preview secret list: entry ${i + 1} of ${list.length} is empty`);
    if (!isUsablePreviewSecret(trimmed)) {
      throw new Error(`preview secret list: entry ${i + 1} of ${list.length} is shorter than ${MIN_PREVIEW_SECRET_LENGTH} characters`);
    }
    return trimmed;
  });
}

/**
 * `path`, normalised, when it is a path on the site itself: it starts with one `/`, has no
 * backslash or control character, resolves to the same origin, and its normalised form does not
 * start with `//` either (`/.//evil.example` and `/%2e//evil.example` normalise to
 * `//evil.example`, which a browser reads as another host). Otherwise null, so the preview route
 * can never redirect to another site (the path is not part of the signed token). The check is on
 * the value returned, not only on the input.
 */
export function safePreviewPath(path: string | null): string | null {
  if (typeof path !== 'string' || path.length === 0 || path.length > MAX_PATH_LENGTH) return null;
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  // Backslashes are read as slashes by browsers ("/\evil.example"); control characters never belong.
  if (/[\\\u0000-\u001f\u007f]/.test(path)) return null;
  const base = 'http://site.invalid';
  let url: URL;
  try {
    url = new URL(path, base);
  } catch {
    return null;
  }
  if (url.origin !== base) return null;
  const normalised = `${url.pathname}${url.search}${url.hash}`;
  if (!normalised.startsWith('/') || normalised.startsWith('//')) return null;
  return normalised;
}

const answer = (status: number) => Response.json({ preview: false }, { status, headers: NO_STORE });

function leaveFor(location: string, cookies: string[]): Response {
  const headers = new Headers({ location, ...NO_STORE });
  for (const cookie of cookies) headers.append('set-cookie', cookie);
  return new Response(null, { status: 307, headers });
}

/** The page that says a preview has ended, the same on every site, to an editor and to whoever was sent a preview. */
const endedPage = () =>
  new Response(
    `<!doctype html>
<html lang="is">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Forskoðuninni er lokið</title>
<style>
:root { color-scheme: light dark }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 17px/1.6 system-ui, sans-serif }
main { max-width: 30em; padding: 2em 1.5em }
h1 { margin: 0 0 .5em; font-size: 1.5em; font-weight: 600; line-height: 1.25 }
p { margin: 0 0 1em }
a { color: inherit; text-underline-offset: .2em }
</style>
</head>
<body>
<main>
<h1>Forskoðuninni er lokið</h1>
<p>Forskoðun er aðeins opin í stuttan tíma í senn, og aðeins ein í einu í sama vafra. Þú getur opnað hana aftur á sama hátt og áður.</p>
<p><a href="?end=1">Skoða vefinn eins og hann er birtur</a></p>
</main>
</body>
</html>
`,
    { headers: { 'content-type': 'text/html; charset=utf-8', ...NO_STORE } },
  );

/**
 * Route handler (GET) for the site's preview route. 401 when the token is missing, malformed,
 * tampered, expired, signed with another secret, or for another tenant; 400 when the path is not
 * a path on this site; a plain 500 when `secrets()` throws or returns an empty entry or one shorter
 * than 32 characters. Draft mode
 * is enabled only after all of that has passed. Then 307 to the path, with the token in an
 * HttpOnly, SameSite=Lax cookie that expires with the token (Secure on https), and beside it the cookie
 * that says which preview is open, for the page's script (`previewOpenCookie`). The path carries, as its fragment, what was
 * opened (`withPreviewMark`, 0.5.1), which `CmsPreview` takes off again. Never cached.
 *
 * `?ended` (PREVIEW_ENDED_PATH) only says that the preview has ended: it changes nothing, so a tab
 * left on it never ends a newer preview. Its link, `?end`, leaves: draft mode off, both cookies
 * deleted, and on to the site's home page. Neither needs a token: all they can do is end the
 * browser's own preview.
 */
export function createPreviewHandler(o: {
  /** The site's tenant slug (`CMS_TENANT`): a token for another tenant is refused. */
  tenant: string;
  /** The site's preview secrets; parsePreviewSecrets reads `CMS_PREVIEW_SECRETS`. */
  secrets: () => string[];
  /** The site's `(await draftMode()).enable()`. */
  enableDraftMode: () => void | Promise<void>;
  /** The site's `(await draftMode()).disable()`. */
  disableDraftMode: () => void | Promise<void>;
  now?: () => number;
}): (req: Request) => Promise<Response> {
  const now = o.now ?? Date.now;
  return async (req) => {
    const url = new URL(req.url);
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    const open = previewOpenCookie(secure !== '');
    if (url.searchParams.has('ended')) return endedPage();
    if (url.searchParams.has('end')) {
      await o.disableDraftMode();
      // A past date, not `Max-Age=0`: Next.js drops that when it merges its own cookies in, and the cookie stays.
      const gone = 'Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
      return leaveFor('/', [`${PREVIEW_COOKIE}=; ${gone}; HttpOnly; SameSite=Lax`, `${open}=; ${gone}; SameSite=Lax${secure}`]);
    }
    const token = url.searchParams.get(PREVIEW_TOKEN_PARAM) ?? '';
    let secrets: string[];
    try {
      secrets = o.secrets().map((s) => (typeof s === 'string' ? s.trim() : ''));
      if (secrets.length === 0 || !secrets.every(isUsablePreviewSecret)) throw new Error('preview secret list: empty or short entry');
    } catch {
      return answer(500);
    }
    const nowSeconds = Math.floor(now() / 1000);
    const claims = verifyPreviewToken({ token, secrets, nowSeconds });
    if (claims === null || claims.tenant !== o.tenant) return answer(401);
    const path = safePreviewPath(url.searchParams.get(PREVIEW_PATH_PARAM));
    if (path === null) return answer(400);

    await o.enableDraftMode();
    // A relative Location: the site's own origin, whatever host the request reached it on.
    return leaveFor(withPreviewMark(path, claims.entry_id), [
      `${PREVIEW_COOKIE}=${token}; Path=/; Max-Age=${Math.max(0, claims.exp - nowSeconds)}; HttpOnly; SameSite=Lax${secure}`,
      `${open}=${claims.entry_id}; Path=/; SameSite=Lax${secure}`,
    ]);
  };
}

/**
 * The preview token for the current request, or null. Draft mode is checked first, and the cookie
 * is read only when draft mode is on, so a normal visitor's page never reads cookies (which would
 * make it dynamic) and a preview cookie without draft mode is ignored. Draft mode without the cookie
 * is a preview whose token has expired, since the cookie goes when the token does: that throws
 * CmsPreviewError `expired`, so the page is never served with published content in the preview's
 * place. Pass the site's own `draftMode` and `cookies` from `next/headers`.
 */
export async function readPreviewToken(o: {
  draftMode: () => Promise<{ isEnabled: boolean }>;
  cookies: () => Promise<{ get(name: string): { value: string } | undefined }>;
}): Promise<string | null> {
  if (!(await o.draftMode()).isEnabled) return null;
  const value = (await o.cookies()).get(PREVIEW_COOKIE)?.value;
  if (value === undefined || value === '') throw new CmsPreviewError(401, 'expired');
  return value;
}

/** The codes of a preview that can't be shown: its own expiry, and the endpoint's refusals (§7.5). */
const REFUSALS: ReadonlySet<string> = new Set(['expired', 'invalid_token', 'not_found', 'draft_invalid']);

/** The preview can't be shown: the CMS's preview endpoint refused it or failed, or its token has expired (§7.5). */
export class CmsPreviewError extends Error {
  constructor(
    readonly status: number,
    /** `expired`, the endpoint's own `invalid_token`, `not_found` or `draft_invalid`, or `error` for anything else. */
    readonly code: string,
  ) {
    super(`cms: preview responded ${status} ${code}`);
    this.name = 'CmsPreviewError';
  }

  /**
   * True when the preview has expired or the endpoint itself refused it. False for a failure that may
   * pass by itself (a 5xx, or an answer that isn't the endpoint's): the page then fails as it does on
   * any failed read, and a reload tries again.
   */
  get refused(): boolean {
    return REFUSALS.has(this.code);
  }
}
