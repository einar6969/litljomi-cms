import { answering, readAnswer, readRouteAccess } from '@/editor/server/read-route';
import { withPageTitles } from '@/editor/server/top-pages';
import { parseRange } from '@/lib/analytics/range';
import { loadAnalytics } from '@/lib/analytics/umami';
import { getAnalyticsEvents, getAnalyticsWebsiteId, getModule } from '@/modules/registry';

// „Tölfræði“'s figures for one range (decision 100, §1.3), asked by the page's own view when the
// editor chooses a period the page did not render with, or ahead of that choice. Each request is
// authorized on its own, as the other read routes are (editor/server/read-route.ts): another site's
// request answers 403, one without a verified session 401, and a tenant that does not exist, whose
// editor is not a member, that is suspended or whose module names no website in Umami 404, before
// Umami is asked anything. The website id comes from that tenant's module alone; of the request,
// only `dagar` is read, and only as 7, 30 or 90. The figures are read from Umami for this request
// and never stored here (`private, no-store`). The period's pages are then matched to the tenant's
// published entries, as the page does for the period it renders (ST-05; editor/server/top-pages.ts
// `withPageTitles`): one read of the Hub's own database with the editor's client, which asks Umami
// nothing and can't fail the period; not for a read the browser has abandoned. `Server-Timing`
// carries how long Umami took, as a duration only. `data` is a static segment under `analytics`,
// which no content type may be named.
// The route's first address (`tolfraedi/gogn`) is not redirected: only the page's own view asked
// it, with `redirect: 'error'`, so a view left open from before would fail on a redirect as on a
// 404, and shows its notice until it is loaded again.
export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ tenant: string }> }): Promise<Response> {
  const range = parseRange(new URL(req.url).searchParams.get('dagar'));
  return answering(async () => {
    const access = await readRouteAccess(req, (await ctx.params).tenant);
    if (access instanceof Response) return access;
    const websiteId = getAnalyticsWebsiteId(access.tenant.slug);
    if (!websiteId) return readAnswer({ error: 'not_found' }, 404);
    const started = performance.now();
    // The request's own signal: a read the browser abandons asks Umami nothing more.
    // The same events the page counts, from the module (decision 122.8); where it names none, the loader's three.
    const figures = await loadAnalytics(websiteId, range, new Date(), req.signal, getAnalyticsEvents(access.tenant.slug)?.events.map(({ event }) => event));
    const took = performance.now() - started;
    const result = req.signal.aborted ? figures : await withPageTitles(access.client, { tenantId: access.tenant.id, module: getModule(access.tenant.slug) }, figures);
    const response = readAnswer(result);
    response.headers.set('server-timing', `umami;dur=${took.toFixed(1)}`);
    return response;
  });
}
