// What the server's Umami loader (umami.ts) and the analytics page's client components share: the
// ranges, the window each one covers, the days in it, and the shape of the figures. Pure and without
// `server-only`, so the browser computes exactly the window and dates the server asks Umami for
// (decision 100). Nothing here reads the environment or the network.

/** The ranges the page offers, in days; any other value is the default. */
export const RANGE_DAYS = [7, 30, 90] as const;
export type RangeDays = (typeof RANGE_DAYS)[number];
export const DEFAULT_RANGE: RangeDays = 30;

/**
 * The custom events counted as contact actions, in the order shown, for a tenant whose module names
 * no events of its own (decision 122.8). Litljómi's sites send these names.
 */
export const CONTACT_EVENTS = ['form-submit', 'tel-click', 'mailto-click'] as const;
export type ContactEvent = (typeof CONTACT_EVENTS)[number];
/** An event the page counts, with what it is called there: a contact action in the editor's words, or one the module named in its own. */
export type ShownEvent = { event: string; label: string };
/**
 * The names of the events a tenant's page counts, in order: the module's own where it names any, else
 * the three contact actions. The page and its read route both ask the loader for these, so a period
 * counts the same events whichever of them read it.
 */
export const countedEvents = (named?: readonly { event: string }[]): readonly string[] => named?.map(({ event }) => event) ?? CONTACT_EVENTS;
/** The card of counted events: its heading and its rows, in order (editor/analytics/events.ts). */
export type ShownEvents = { heading: string; events: ShownEvent[] };

export const DAY_MS = 86_400_000;

/** The range from the page's `?dagar=` value: exactly "7", "30" or "90"; anything else is the default. */
export function parseRange(value: unknown): RangeDays {
  return RANGE_DAYS.find((days) => value === String(days)) ?? DEFAULT_RANGE;
}

/**
 * The range Umami's own UI sends for "Last 7 days", "Last 30 days" and "Last 90 days", so that the
 * figures here match Umami's field by field. Umami v3.5.1, src/lib/date.ts `parseDateRange('7day',
 * …, timezone)`: `startDate = subDays(startOfDay(now), 7)`, `endDate = endOfDay(now)`, with `now` in
 * the website's timezone; useDateParameters then sends both as UTC milliseconds (`startAt`, `endAt`).
 * So "last 7 days" is today and the 7 whole days before it, to the last millisecond of today.
 * Reykjavík keeps UTC+0 all year (no daylight saving since 1968), so its calendar day is the UTC day
 * and no zone conversion is needed; a test holds that.
 */
export function umamiDateRange(days: RangeDays, now: Date): { startAt: number; endAt: number } {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return { startAt: today - days * DAY_MS, endAt: today + DAY_MS - 1 };
}

/** Every day of a window, oldest first, as `YYYY-MM-DD`: the series' days, and the chart's dates before the figures come. */
export function windowDates(startAt: number, endAt: number): string[] {
  const dates: string[] = [];
  for (let at = startAt; at <= endAt; at += DAY_MS) dates.push(new Date(at).toISOString().slice(0, 10));
  return dates;
}

export type Totals = { visitors: number; visits: number; pageviews: number };
export type Day = { date: string; visitors: number; pageviews: number };
export type Ranked = { name: string; visitors: number };
/**
 * A page by its address, as Umami lists it, and the title of the published entry whose address on the
 * site it is, where there is one (editor/server/top-pages.ts `titlePages`). Two addresses of one entry
 * are two rows.
 */
export type PageRow = Ranked & { title?: string };
/**
 * One row of „Hvaðan gestir koma“: a host of no service, or a service with the hosts Umami listed for
 * it (sources.ts `groupSources`, which says why a service has no sum).
 */
export type Source = {
  /**
   * The service's key (sources.ts; its plain name is `t.analytics.sources[service]`), or null for a
   * host that is no service's: the row is that host.
   */
  service: string | null;
  /** The hosts, each with Umami's own figure for it, the largest first. Exactly one for a host of no service. */
  hosts: Ranked[];
  /**
   * The row's one figure, only where Umami counted it for the whole row: the host's own, for a host of
   * no service, or for a service that has no other host. Null: each host carries its own figure under
   * the service's name, and the service has none.
   */
  visitors: number | null;
};
/** One period's figures, read at once (umami.ts). */
export type AnalyticsData = {
  range: RangeDays;
  /** The range's totals, and the same for the period before it as Umami compares them. */
  totals: Totals;
  previous: Totals;
  /** Every day of the range, oldest first, with zeros where Umami has none. `date` is `YYYY-MM-DD`. */
  days: Day[];
  /** Up to 10 pages, by visitors, as Umami ranks them; the page and its route add the titles. */
  pages: PageRow[];
  /**
   * Up to 10 referring hosts, by visitors, as Umami ranks them: the list as it was before the hosts were
   * gathered by service. The view reads `sources`; this stays so that a view opened before `sources`
   * existed, and still open, goes on showing true rows when it reads another period.
   */
  referrers: Ranked[];
  /**
   * Up to 10 referring sites: a host with its own figure, or a service with its hosts gathered under it,
   * each host with its own figure and the service with none (sources.ts `groupSources`).
   */
  sources: Source[];
  /**
   * The events the page counts, each counted, in the order asked for: the module's own where it names
   * any, else `CONTACT_EVENTS`. The name `contacts` is from before a module could name them.
   */
  contacts: { event: string; count: number }[];
};

export type AnalyticsResult = { status: 'ok'; data: AnalyticsData } | { status: 'not-configured' } | { status: 'error' };

/**
 * A day of the start page's 30 days, with its day of the period before by position (`prevDate`): the
 * visitors and page views of each, all from the one `pageviews` answer with `compare=prev`.
 */
export type SummaryDay = { date: string; prevDate: string; visitors: number; pageviews: number; prevVisitors: number; prevPageviews: number };
/** The start page's 30 days (umami.ts `loadSummary`): three requests, no lists but the pages. */
export type SummaryData = {
  totals: Totals;
  previous: Totals;
  /** Every day of the window, oldest first, each with its day of the period before by position. */
  days: SummaryDay[];
  /** Up to 10 pages by visitors, as Umami ranks them. */
  pages: Ranked[];
};
export type SummaryResult = { status: 'ok'; data: SummaryData } | { status: 'not-configured' } | { status: 'error' };

/**
 * A thenable as a real promise that never rejects: a rejection is a failure. React hands a client
 * component the server's promise with a `then` that returns nothing.
 */
export function settled<T extends { status: string }>(source: PromiseLike<T>): Promise<T | { status: 'error' }> {
  return new Promise<T>((resolve, reject) => void source.then(resolve, reject)).catch(() => ({ status: 'error' as const }));
}
