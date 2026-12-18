import type { EntryView } from '@litljomi/cms-schema';

// The view an editor chose for a list (decision 103.3): a cookie on the list's own address, so every
// tenant and collection has its own, the server draws the page in that view at once, and no request
// is made for it. It holds the view's name and nothing else.

export const VIEW_COOKIE = 'entry_view';

const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** The view to show: the one remembered, if the module still offers it, else the module's first. */
export const chosenView = (views: readonly EntryView[], remembered: string | undefined): EntryView => views.find((view) => view === remembered) ?? views[0] ?? 'table';

/** The cookie that remembers `view` for the list at `path`. */
export const viewCookie = (path: string, view: EntryView, secure: boolean): string =>
  `${VIEW_COOKIE}=${view}; Path=${path}; Max-Age=${YEAR_SECONDS}; SameSite=Lax${secure ? '; Secure' : ''}`;

/** The view a `document.cookie` string remembers. */
export const rememberedView = (cookies: string): string | undefined =>
  cookies
    .split('; ')
    .find((c) => c.startsWith(`${VIEW_COOKIE}=`))
    ?.slice(VIEW_COOKIE.length + 1);
