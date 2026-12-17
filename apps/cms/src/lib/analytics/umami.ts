import 'server-only';
import { z } from 'zod';

// The site's figures for the editor's „Tölfræði“ page (decision 100, §1.3), read from Litljómi's
// own Umami on each request and never stored: no cache, no table. Server-only, and without the
// Supabase secret key, so not under privileged/.
//
// What reaches Umami is fixed here: five GET requests to fixed paths for one website, with the
// range, the timezone and the request's own unit, type or limit. The website id comes from the
// module of the tenant resolved for the request (the page); nothing from the browser's request
// is ever passed on, so no filter (`path`, `referrer`, …) and no other website can be asked for.
// The key is sent only as the bearer token; neither it nor Umami's answer is ever logged.
//
// Endpoints and shapes: Umami v3.5.1 (also in v3.2.0), src/app/api/websites/[websiteId]/
// stats, pageviews and metrics, with analytics-schema.ts and src/lib/schema.ts `withDateRange`.
// `bounces` and `totaltime` are left out: v3.5.1 counts custom events in them, so they mean other
// things than before the upgrade. `/api/config` is gone in v3.5.1 and is not used.

/** The ranges the page offers, in days; any other value is the default. */
export const RANGE_DAYS = [7, 30, 90] as const;
export type RangeDays = (typeof RANGE_DAYS)[number];
export const DEFAULT_RANGE: RangeDays = 30;

/** The timezone of every request: days begin and end at midnight in Reykjavík. */
export const TIMEZONE = 'Atlantic/Reykjavik';

/** The custom events counted as contact actions, in the order shown. Litljómi's sites send these names. */
export const CONTACT_EVENTS = ['form-submit', 'tel-click', 'mailto-click'] as const;
export type ContactEvent = (typeof CONTACT_EVENTS)[number];

/** How long one request to Umami may take before the page says the figures could not be read. */
// 10 s: Netlify's own limit for a request to the Umami instance. A cold instance took over 5 s on
// 2026-12-17 (first production request after the deploy), and the page streams, so only its panel waits.
const TIMEOUT_MS = 10_000;
/** How many pages and referring sites are listed. */
const TOP = 10;
// Custom events are asked for widely, so the three contact events are never cut off by others.
const EVENTS_LIMIT = 100;
const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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

export type Totals = { visitors: number; visits: number; pageviews: number };
export type Day = { date: string; visitors: number; pageviews: number };
export type Ranked = { name: string; visitors: number };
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

const count = z.coerce.number().pipe(z.number().int().nonnegative());
const values = z.object({ pageviews: count, visitors: count, visits: count });
const statsSchema = values.extend({ comparison: values });
const point = z.object({ x: z.string(), y: count });
const seriesSchema = z.object({ pageviews: z.array(point), sessions: z.array(point) });
const rowsSchema = z.array(z.object({ x: z.string().nullable(), y: count }));

/** Umami's address and key, read when asked; null when either is missing or the address is unfit. */
function config(): { base: string; key: string } | null {
  const raw = process.env.UMAMI_API_URL?.trim();
  const key = process.env.UMAMI_API_KEY?.trim();
  if (!raw || !key) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local))) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return { base: `${url.origin}${url.pathname.replace(/\/+$/, '')}`, key };
}

class UmamiError extends Error {}

/** One GET to Umami, its JSON read against `schema`. A failure says only which request and why. */
async function ask<T>(base: string, key: string, path: string, query: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
  const url = `${base}${path}?${new URLSearchParams(query).toString()}`;
  const name = `${path.split('/').pop()}${query.type ? `:${query.type}` : ''}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new UmamiError(`${name} ${(error as Error)?.name === 'TimeoutError' ? 'timeout' : 'network'}`);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new UmamiError(`${name} ${response.status}`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new UmamiError(`${name} not json`);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new UmamiError(`${name} unexpected shape`);
  return parsed.data;
}

/** A day bucket's date: v3.2.0 writes "2026-11-16 00:00:00", v3.5.1 "2026-11-16T00:00:00Z" (rehearsal, 2026-12-17). */
const dayOf = (x: string): string | null => /^(\d{4}-\d{2}-\d{2})/.exec(x)?.[1] ?? null;
const pick = ({ visitors, visits, pageviews }: Totals): Totals => ({ visitors, visits, pageviews });
const ranked = (rows: z.infer<typeof rowsSchema>): Ranked[] => rows.filter((row): row is { x: string; y: number } => typeof row.x === 'string' && row.x !== '').map((row) => ({ name: row.x, visitors: row.y }));

/**
 * The website's figures for the last `range` days. `websiteId` must come from the module of the
 * tenant resolved for the request, never from the request. Not configured: the address or key is
 * missing. Error: any request failed, timed out or answered in another shape; the page then says
 * so in its own panel, and nothing else waits on Umami.
 */
export async function loadAnalytics(websiteId: string, range: RangeDays, now: Date = new Date()): Promise<AnalyticsResult> {
  const settings = config();
  if (!settings) return { status: 'not-configured' };
  if (!UUID.test(websiteId)) return { status: 'error' };
  const { base, key } = settings;
  const { startAt, endAt } = umamiDateRange(range, now);
  const window = { startAt: String(startAt), endAt: String(endAt), timezone: TIMEZONE };
  const path = (endpoint: string) => `/api/websites/${websiteId}/${endpoint}`;
  try {
    const [stats, series, pages, referrers, events] = await Promise.all([
      ask(base, key, path('stats'), window, statsSchema),
      ask(base, key, path('pageviews'), { ...window, unit: 'day' }, seriesSchema),
      ask(base, key, path('metrics'), { ...window, type: 'path', limit: String(TOP) }, rowsSchema),
      ask(base, key, path('metrics'), { ...window, type: 'referrer', limit: String(TOP) }, rowsSchema),
      ask(base, key, path('metrics'), { ...window, type: 'event', limit: String(EVENTS_LIMIT) }, rowsSchema),
    ]);
    const byDay = new Map<string, Day>();
    for (let at = startAt; at <= endAt; at += DAY_MS) {
      const date = new Date(at).toISOString().slice(0, 10);
      byDay.set(date, { date, visitors: 0, pageviews: 0 });
    }
    for (const { x, y } of series.pageviews) {
      const day = byDay.get(dayOf(x) ?? '');
      if (day) day.pageviews += y;
    }
    for (const { x, y } of series.sessions) {
      const day = byDay.get(dayOf(x) ?? '');
      if (day) day.visitors += y;
    }
    const contacts = CONTACT_EVENTS.map((event) => ({ event, count: events.filter((row) => row.x === event).reduce((sum, row) => sum + row.y, 0) }));
    return {
      status: 'ok',
      data: { range, totals: pick(stats), previous: pick(stats.comparison), days: [...byDay.values()], pages: ranked(pages), referrers: ranked(referrers), contacts },
    };
  } catch (error) {
    console.error(`analytics: umami ${error instanceof UmamiError ? error.message : 'failed'}`);
    return { status: 'error' };
  }
}
