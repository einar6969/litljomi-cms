// What the server's Umami loader (umami.ts) and the analytics page's client components share: the
// ranges, the window each one covers, the days in it, and the shape of the figures. Pure and without
// `server-only`, so the browser computes exactly the window and dates the server asks Umami for
// (decision 100). Nothing here reads the environment or the network.

/** The ranges the page offers, in days; any other value is the default. */
export const RANGE_DAYS = [7, 30, 90] as const;
export type RangeDays = (typeof RANGE_DAYS)[number];
export const DEFAULT_RANGE: RangeDays = 30;

/** The custom events counted as contact actions, in the order shown. Litljómi's sites send these names. */
export const CONTACT_EVENTS = ['form-submit', 'tel-click', 'mailto-click'] as const;
export type ContactEvent = (typeof CONTACT_EVENTS)[number];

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
/** One period's figures, read at once (umami.ts). */
export type AnalyticsData = {
  range: RangeDays;
  /** The range's totals, and the same for the period before it as Umami compares them. */
  totals: Totals;
  previous: Totals;
  /** Every day of the range, oldest first, with zeros where Umami has none. `date` is `YYYY-MM-DD`. */
  days: Day[];
  /** Up to 10 pages and referring sites, by visitors, as Umami ranks them. */
  pages: Ranked[];
  referrers: Ranked[];
  /** The contact actions, each counted, in `CONTACT_EVENTS` order. */
  contacts: { event: ContactEvent; count: number }[];
};

export type AnalyticsResult = { status: 'ok'; data: AnalyticsData } | { status: 'not-configured' } | { status: 'error' };

/** One day of the start page's chart: the visitors, and the visitors of the same day of the period before. */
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
