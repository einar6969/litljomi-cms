// The broken-link line put away (ST-03: it repeats after seven days, not daily): a cookie on the tenant's own address,
// so that the server draws the start page without the line at once. It ends by itself after a week, and holds when the
// latest link was found, so that a link found or repaired after that brings the line back. This browser only; nothing is stored of it.

export const LINKS_COOKIE = 'links_seen';

const WEEK_SECONDS = 7 * 24 * 60 * 60;

/** The cookie that puts the line away for the tenant at `path` (`/t/<tenant>`). */
export const linksCookie = (path: string, newest: string, secure: boolean): string =>
  `${LINKS_COOKIE}=${Date.parse(newest)}; Path=${path}; Max-Age=${WEEK_SECONDS}; SameSite=Lax${secure ? '; Secure' : ''}`;

/** Whether the line is put away: nothing has been found since. */
export const linksPutAway = (cookie: string | undefined, newest: string | null): boolean => cookie !== undefined && /^\d{1,15}$/.test(cookie) && newest !== null && Date.parse(newest) <= Number(cookie);
