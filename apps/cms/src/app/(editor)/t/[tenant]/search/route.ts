import type { ContentType } from '@litljomi/cms-schema';
import { MAX_QUERY_LENGTH } from '@/editor/entry-list-filter';
import { answering, badRequest, readAnswer, readRouteAccess } from '@/editor/server/read-route';
import { recordFriction } from '@/editor/server/friction';
import { recentEntries, searchEntries, searchFiles, type SearchScope } from '@/editor/server/search';
import { getModule, getType } from '@/modules/registry';

// Universal search (Einar, 2026-12-18; decision 113.4). Two questions, one at a time: `?q=` searches
// the titles and the text of the tenant's entries, single pages included, and its files, neither in
// the trash; `?recent=1` answers the entries the signed-in editor saved last. Authorized like the
// editor's other read routes (editor/server/read-route.ts): another site's request 403, no verified
// session 401, a tenant that doesn't exist, isn't the editor's or is suspended 404, before anything is
// read. The question is validated first (400) and read with the editor's own session, so RLS decides
// the rows; whose the last entries are comes from that session, never from the address. If one of the
// two searches fails, the answer is 500: half an answer would say that the other found nothing. Never
// cached, and nothing here writes the question down (a search that finds nothing is counted, without it); no error text. `search` is a static segment, which no content type may be
// named (RESERVED_TYPE_NAMES).
export const dynamic = 'force-dynamic';

const MIN = 2;

/** What is asked: a text to search for, or null for the last entries; undefined for anything else. */
function questionIn(params: URLSearchParams): string | null | undefined {
  const [q, recent] = [params.getAll('q'), params.getAll('recent')];
  if (q.length === 0 && recent.length === 1 && recent[0] === '1') return null;
  if (q.length !== 1 || recent.length > 0) return undefined;
  // A letter and its accent as one character, as the text searched is kept (§4.3).
  const text = q[0]!.trim().normalize('NFC');
  return text.length < MIN || text.length > MAX_QUERY_LENGTH ? undefined : text;
}

export async function GET(req: Request, ctx: { params: Promise<{ tenant: string }> }): Promise<Response> {
  const question = questionIn(new URL(req.url).searchParams);
  if (question === undefined) return badRequest();
  return answering(async () => {
    const access = await readRouteAccess(req, (await ctx.params).tenant);
    if (access instanceof Response) return access;
    const { client, tenant, userId } = access;
    const manifest = getModule(tenant.slug);
    const types = (manifest?.types ?? []).flatMap(({ name }): [string, ContentType][] => {
      const type = getType(tenant.slug, name);
      return type ? [[name, type]] : [];
    });
    const scope: SearchScope = { tenantId: tenant.id, tenantSlug: tenant.slug, structure: manifest?.structure ?? [], types: new Map(types), signal: req.signal };
    if (question === null) return readAnswer({ hits: await recentEntries(client, scope, userId) });
    const [entries, files] = await Promise.all([searchEntries(client, scope, question), searchFiles(client, scope, question)]);
    // Counted, never what was asked (SV-10). A question the editor has already typed past is not.
    if (entries.hits.length === 0 && files.files.length === 0 && !req.signal.aborted) recordFriction(client, 'search_empty', 'none');
    return readAnswer({ ...entries, ...files });
  });
}
