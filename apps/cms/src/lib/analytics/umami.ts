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

// One request at a time, never in parallel. Umami runs as a Netlify function, and Netlify gives each
// request an instance of its own: a warm instance answers in about 0.7 s, a cold one in about 8.5 s
// (Umami's Netlify function logs, 2026-12-18). Tracking traffic keeps about one instance warm, so the
// five requests in parallel that this loader first made needed four cold starts, and a first load
// took 9–10 s; a keep-alive heartbeat didn't help (a cold start 8 s after warm pings). One after the
// other, they all reach the warm instance: about 5 × 0.7 s, the overview after the first two.

/** How long one request to Umami may take before the page says the figures could not be read. */
// 10 s: Netlify's own limit for a request to the Umami instance. A cold instance took over 5 s on
// 2026-12-17 (first production request after the deploy), and the page streams, so only its panel waits.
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
 * The website's figures for the last `range` days, in two parts read one after the other: the
 * summary (stats, then pageviews: the totals and the days) and then the details (metrics by path,
 * by referrer, then by event: the lists and the contact actions). One request at a time, so a page
 * fills its overview after two answers. The details are asked for only once the summary is in; if
 * the summary fails, the details fail too without asking Umami anything, and if one of the details
 * fails, the rest are not asked for.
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

  const summary = failingAs(abandoned, async (): Promise<SummaryResult> => {
    const stats = await ask(base, key, path('stats'), window, statsSchema, abandoned);
    const series = await ask(base, key, path('pageviews'), { ...window, unit: 'day' }, seriesSchema, abandoned);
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
          const pages = await ask(base, key, path('metrics'), { ...window, type: 'path', limit: String(TOP) }, rowsSchema, abandoned);
          const referrers = await ask(base, key, path('metrics'), { ...window, type: 'referrer', limit: String(TOP) }, rowsSchema, abandoned);
          const events = await ask(base, key, path('metrics'), { ...window, type: 'event', limit: String(EVENTS_LIMIT) }, rowsSchema, abandoned);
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
