import 'server-only';

// What a POST route of the editor asks before anything else (the exit endpoint, t/[tenant]/save-draft).
// Next.js checks a server action's origin itself, and nothing for a route handler.

/** The most a write route reads: also what a browser lets a page's `keepalive` requests carry in all. */
export const MAX_BODY_BYTES = 64 * 1024;

/**
 * Whether one of the CMS's own pages sent this request. Stricter than a read route's check
 * (`fromThisOrigin`), because it writes: `Sec-Fetch-Site` must be `same-origin`, so a page of another
 * subdomain (`same-site`) is refused as any other site is. Without that header (an older browser, or
 * no browser) the `Origin` must be there and name the host the request came to. Neither header can be
 * set by a page. The session cookies are SameSite=Lax besides, and a route that requires JSON makes a
 * browser ask first (a preflight) from any other origin, which nothing here ever allows.
 */
export function fromOwnPage(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin';
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (origin === null || host === null) return false;
  try {
    const { protocol, host: from } = new URL(origin);
    return (protocol === 'https:' || protocol === 'http:') && from === host;
  } catch {
    return false; // `null`, from a sandboxed frame or a file
  }
}

/** The media type, without its parameters, is JSON's. */
export const isJson = (request: Request): boolean => (request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase() === 'application/json';

/**
 * The request's body as JSON, read no further than MAX_BODY_BYTES whatever its length header says:
 * `too_large` past it, `invalid` when it is not JSON in UTF-8.
 */
export async function readJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false; why: 'too_large' | 'invalid' }> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return { ok: false, why: 'too_large' };
  if (request.body === null) return { ok: false, why: 'invalid' };
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let read = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      read += value.byteLength;
      if (read > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, why: 'too_large' };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, why: 'invalid' };
  }
}
