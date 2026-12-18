import { previewMediaPath } from '@litljomi/cms-schema';
import { answering, badRequest, readAnswer, readRouteAccess } from '@/editor/server/read-route';
import { searchEntries } from '@/editor/server/search';
import { getModule, getType } from '@/modules/registry';

// Universal search (Einar, 2026-12-18): `?q=` searches the titles of the tenant's entries, not in the
// trash, across the module's types (single pages included), newest change first, at most eight.
// Authorized like the editor's other read routes (editor/server/read-route.ts): another site's
// request 403, no verified session 401, a tenant that doesn't exist, isn't the editor's or is
// suspended 404, before anything is read. The query is validated (400) and read with the editor's
// own session, so RLS decides the rows. Titles only: no full-text search (decision 10.2). Never
// cached; no error text. `search` is a static segment, which no content type may be named
// (RESERVED_TYPE_NAMES).
export const dynamic = 'force-dynamic';

const MIN = 2;
const MAX = 200;

export async function GET(req: Request, ctx: { params: Promise<{ tenant: string }> }): Promise<Response> {
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim();
  if (q.length < MIN || q.length > MAX) return badRequest();
  return answering(async () => {
    const access = await readRouteAccess(req, (await ctx.params).tenant);
    if (access instanceof Response) return access;
    const manifest = getModule(access.tenant.slug);
    if (!manifest) return readAnswer({ hits: [] });
    const hits = await searchEntries(access.client, {
      tenantId: access.tenant.id,
      tenantSlug: access.tenant.slug,
      structure: manifest.structure ?? [],
      types: manifest.types.map((type) => type.name),
      mediaPathOf: (type) => {
        const found = getType(access.tenant.slug, type);
        return found ? previewMediaPath(found) : null;
      },
      q,
      signal: req.signal,
    });
    return readAnswer({ hits });
  });
}
