import 'server-only';
import { z } from 'zod';
import { combine, CONTACT_EVENTS, umamiDateRange, windowDates, type AnalyticsResult, type Day, type DetailsResult, type RangeDays, type Ranked, type SummaryResult, type Totals } from './range';

// The site's figures for the editor's „Tölfræði“ page (decision 100, §1.3), read from Litljómi's
// own Umami on each request and never stored here: no cache, no table. Server-only, and without the
// Supabase secret key, so not under privileged/. The ranges, their windows and the figures' shape
// are in range.ts, which the page's client components share.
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

/** The timezone of every request: days begin and end at midnight in Reykjavík. */
export const TIMEZONE = 'Atlantic/Reykjavik';

// The five requests go out at once. Umami runs on Vercel in Dublin (dub1, next to its database and
// this app) with Fluid compute, where one instance serves concurrent requests: measured 2026-12-18,
// five at once took 0.33 s warm and 2.1 s from cold, one after another 0.94 s warm. On Netlify
// (until 2026-12-18) each request needed an instance of its own and they were asked one at a time.

/** How long one request to Umami may take before the page says the figures could not be read. */
// 10 s: a cold start on Netlify took over 5 s (2026-12-17); on Vercel about 2 s. The page streams,
// so only its panel waits.
const TIMEOUT_MS = 10_000;
/** How many pages and referring sites are listed. */
const TOP = 10;
// Custom events are asked for widely, so the three contact events are never cut off by others.
const EVENTS_LIMIT = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
async function ask<T>(base: string, key: string, path: string, query: Record<string, string>, schema: z.ZodType<T>, abandoned?: AbortSignal): Promise<T> {
  const url = `${base}${path}?${new URLSearchParams(query).toString()}`;
  const name = `${path.split('/').pop()}${query.type ? `:${query.type}` : ''}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal: abandoned ? AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), abandoned]) : AbortSignal.timeout(TIMEOUT_MS),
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

/** The two parts of a range's figures, each a promise that never rejects (`startAnalytics`). */
export type AnalyticsParts = { summary: Promise<SummaryResult>; details: Promise<DetailsResult> };

/**
 * The website's figures for the last `range` days, in two parts, all five requests sent at once:
 * the summary (stats and pageviews: the totals and the days) and the details (metrics by path, by
 * referrer and by event: the lists and the contact actions). The summary settles when its two
 * answers are in; the details when theirs are and the summary is fine (a failed summary fails them).
 *
 * `websiteId` must come from the module of the tenant resolved for the request, never from the
 * request. Not configured: the address or key is missing (both parts say so, and nothing is asked).
 * Error: a request failed, timed out or answered in another shape; the page then says so in its own
 * place, and nothing else waits on Umami.
 */
export function startAnalytics(websiteId: string, range: RangeDays, now: Date = new Date(), abandoned?: AbortSignal): AnalyticsParts {
  const settings = config();
  if (!settings) return { summary: Promise.resolve({ status: 'not-configured' }), details: Promise.resolve({ status: 'not-configured' }) };
  if (!UUID.test(websiteId)) return { summary: Promise.resolve({ status: 'error' }), details: Promise.resolve({ status: 'error' }) };
  const { base, key } = settings;
  const { startAt, endAt } = umamiDateRange(range, now);
  const window = { startAt: String(startAt), endAt: String(endAt), timezone: TIMEZONE };
  const path = (endpoint: string) => `/api/websites/${websiteId}/${endpoint}`;

  const asked = {
    stats: ask(base, key, path('stats'), window, statsSchema, abandoned),
    series: ask(base, key, path('pageviews'), { ...window, unit: 'day' }, seriesSchema, abandoned),
    pages: ask(base, key, path('metrics'), { ...window, type: 'path', limit: String(TOP) }, rowsSchema, abandoned),
    referrers: ask(base, key, path('metrics'), { ...window, type: 'referrer', limit: String(TOP) }, rowsSchema, abandoned),
    events: ask(base, key, path('metrics'), { ...window, type: 'event', limit: String(EVENTS_LIMIT) }, rowsSchema, abandoned),
  };
  // A part that has already failed doesn't read the others; their failures are then nobody's.
  for (const request of Object.values(asked)) request.catch(() => undefined);

  const summary = failingAs(abandoned, async (): Promise<SummaryResult> => {
    const [stats, series] = await Promise.all([asked.stats, asked.series]);
    const byDay = new Map<string, Day>(windowDates(startAt, endAt).map((date) => [date, { date, visitors: 0, pageviews: 0 }]));
    for (const { x, y } of series.pageviews) {
      const day = byDay.get(dayOf(x) ?? '');
      if (day) day.pageviews += y;
    }
    for (const { x, y } of series.sessions) {
      const day = byDay.get(dayOf(x) ?? '');
      if (day) day.visitors += y;
    }
    return { status: 'ok', data: { range, totals: pick(stats), previous: pick(stats.comparison), days: [...byDay.values()] } };
  });

  const details = summary.then((first) =>
    first.status !== 'ok'
      ? first
      : failingAs(abandoned, async (): Promise<DetailsResult> => {
          const [pages, referrers, events] = await Promise.all([asked.pages, asked.referrers, asked.events]);
          const contacts = CONTACT_EVENTS.map((event) => ({ event, count: events.filter((row) => row.x === event).reduce((sum, row) => sum + row.y, 0) }));
          return { status: 'ok', data: { pages: ranked(pages), referrers: ranked(referrers), contacts } };
        }),
  );
  return { summary, details };
}

/**
 * Runs one part; anything it throws is that part's failure, logged by which request and why only.
 * A part whose request was abandoned (the browser went away) is a failure no one reads, and isn't logged.
 */
async function failingAs<T>(abandoned: AbortSignal | undefined, read: () => Promise<T>): Promise<T | { status: 'error' }> {
  try {
    if (abandoned?.aborted) return { status: 'error' };
    return await read();
  } catch (error) {
    if (abandoned?.aborted) return { status: 'error' };
    console.error(`analytics: umami ${error instanceof UmamiError ? error.message : 'failed'}`);
    return { status: 'error' };
  }
}

/**
 * The whole of a range's figures, both parts read as `startAnalytics` reads them: for the page's
 * route. `abandoned`: the route's request signal, so Umami is asked nothing more once the browser
 * has gone (a view closed, or a read ahead it no longer needs).
 */
export function loadAnalytics(websiteId: string, range: RangeDays, now: Date = new Date(), abandoned?: AbortSignal): Promise<AnalyticsResult> {
  const { summary, details } = startAnalytics(websiteId, range, now, abandoned);
  return combine(summary, details);
}
