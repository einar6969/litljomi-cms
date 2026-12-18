import type { AnalyticsResult, RangeDays } from '@/lib/analytics/range';

/** The address of the page's own route for one range's figures (analytics/data/route.ts). */
export const rangeDataPath = (tenantSlug: string, range: RangeDays): string => `/t/${encodeURIComponent(tenantSlug)}/analytics/data?dagar=${range}`;

/**
 * One range's figures from the page's own route, which authorizes the request afresh. Anything but
 * a well-formed answer is a failure: an expired session (401, or the sign-in page the proxy
 * redirects to, which `redirect: 'error'` refuses), a refusal, a server error, or a body of another
 * shape. Never stored by the browser (`no-store`).
 */
export async function fetchRange(tenantSlug: string, range: RangeDays, signal: AbortSignal): Promise<AnalyticsResult> {
  const response = await fetch(rangeDataPath(tenantSlug, range), {
    method: 'GET',
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (!response.ok) return { status: 'error' };
  const body = (await response.json()) as { status?: unknown; data?: { range?: unknown; days?: unknown } } | null;
  if (body?.status === 'not-configured') return { status: 'not-configured' };
  // The range is checked, so figures can only ever be shown under the range they were read for.
  if (body?.status === 'ok' && body.data?.range === range && Array.isArray(body.data.days)) return body as AnalyticsResult;
  return { status: 'error' };
}
