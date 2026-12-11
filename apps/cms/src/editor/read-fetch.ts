/** What a read route of the editor answered: its JSON, or why there is none. */
export type ReadAnswer = { ok: true; body: unknown } | { ok: false; code: 'auth' | 'error' };

/**
 * A GET of one of the editor's own read routes under `/t/<tenant>/` (a plain request, outside the
 * queue Next.js keeps for server actions). Same origin only, with the session's cookies, never
 * cached. Redirects are not followed: the proxy sends a request without a session to the sign-in
 * page, and that is `auth`, as the route's own 401 is. Anything else that is not a 200 with JSON is
 * the generic error.
 */
export async function readJson(path: string): Promise<ReadAnswer> {
  try {
    const response = await fetch(path, { method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'manual', headers: { accept: 'application/json' } });
    if (response.status === 401 || response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) return { ok: false, code: 'auth' };
    if (response.status !== 200) return { ok: false, code: 'error' };
    return { ok: true, body: (await response.json()) as unknown };
  } catch {
    return { ok: false, code: 'error' };
  }
}
