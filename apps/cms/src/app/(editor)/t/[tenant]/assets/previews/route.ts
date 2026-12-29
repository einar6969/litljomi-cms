import { z } from 'zod';
import { assetIdShape } from '@/editor/media/asset-metadata';
import { MAX_PREVIEW_IDS } from '@/editor/media/preview-batch';
import { loadAssetPreviews } from '@/editor/server/asset-previews';
import { answering, badRequest, readAnswer, readRouteAccess } from '@/editor/server/read-route';

// The previews of a form's images, all in one request (§5.6): `?ids=` holds 1 to 50 file ids,
// separated by commas, and the answer maps each file the editor may see to its signed thumbnail
// (or its original, for a file that cannot have one), default alt text, focal point and own caption
// (`assetPreviewAction` answers the first three for one file). A GET, so the fields' reads stay out of the queue
// Next.js keeps for server actions. Like an action, any signed-in user can call it with any
// address: the query is validated (400), the session verified (401), the tenant taken from the
// address through `api.my_tenants` and required to be active (404), and the files read and signed
// with the editor's own session, filtered to that tenant, so RLS and Storage RLS decide. A file of
// another tenant, or one that does not exist, is simply absent. Never cached; no error text.
export const dynamic = 'force-dynamic';

const idsShape = z.array(assetIdShape).min(1).max(MAX_PREVIEW_IDS);

export async function GET(req: Request, ctx: { params: Promise<{ tenant: string }> }): Promise<Response> {
  const ids = idsShape.safeParse(new URL(req.url).searchParams.get('ids')?.split(',') ?? []);
  if (!ids.success) return badRequest();
  return answering(async () => {
    const access = await readRouteAccess(req, (await ctx.params).tenant);
    if (access instanceof Response) return access;
    return readAnswer(await loadAssetPreviews(access.client, access.tenant.id, [...new Set(ids.data)]));
  });
}
