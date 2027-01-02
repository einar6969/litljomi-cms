import { previewMediaPath } from '@litljomi/cms-schema';
import { z } from 'zod';
import { answering, badRequest, readAnswer, readRouteAccess } from '@/editor/server/read-route';
import { MAX_QUERY_LENGTH } from '@/editor/entry-list-filter';
import { listReferenceOptions, MAX_REFERENCE_IDS, MAX_REFERENCE_PAGE, type ReferenceQuery } from '@/editor/server/reference-options';
import { singleName } from '@/editor/structure';
import { getModule, getType } from '@/modules/registry';

// The reference picker's list (spec §5.2): `?types=` holds 1 to 20 content type names, separated by
// commas, and the answer is the entries of those types in the tenant of the address that a
// reference may point to, the first 200. For the entries past those (NV-05): `q` (every word is found
// in the title, the fact or the address), `facet` and `page` (1 to 5, each with the ones before it), or,
// alone, `ids` (1 to 50 canonical UUIDs). A GET, so a form's reference fields stay out of the queue Next.js keeps
// for server actions. Like an action, any signed-in user can call it with any address: the query is
// validated (400), the session verified (401), the tenant taken from the address through
// `api.my_tenants` and required to be active (404), and the entries read with the editor's own
// session, so RLS decides which are visible. The types are only a filter over rows the editor may
// read anyway; a target of a type the field does not allow is refused at publish by the field's
// projection (M2-04). The folder's name is one no content type can have (RESERVED_TYPE_NAMES).
// Never cached; no error text.
export const dynamic = 'force-dynamic';

// Content type names (packages/schema: lower-case kebab).
const typeName = z.string().max(100).regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
const typesShape = z.array(typeName).min(1).max(20);

// Canonical, as the database stores a reference (§4.3).
const idsShape = z.array(z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)).min(1).max(MAX_REFERENCE_IDS);
const words = z.string().trim().max(MAX_QUERY_LENGTH).optional();
const narrowShape = z.object({ q: words, facet: words, page: z.string().regex(/^[1-9]$/).transform(Number).refine((n) => n <= MAX_REFERENCE_PAGE).optional() });

/** What the address asks for among the types' entries, or null when it isn't one of the above. */
function queryOf(params: URLSearchParams): ReferenceQuery | null {
  const asked = Object.fromEntries(['q', 'facet', 'page'].flatMap((name) => (params.has(name) ? [[name, params.get(name)!]] : [])));
  if (params.has('ids')) {
    const ids = idsShape.safeParse(params.get('ids')!.split(','));
    return ids.success && Object.keys(asked).length === 0 ? { ids: ids.data } : null;
  }
  return narrowShape.safeParse(asked).data ?? null;
}

export async function GET(req: Request, ctx: { params: Promise<{ tenant: string }> }): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const types = typesShape.safeParse(params.get('types')?.split(',') ?? []);
  const ask = queryOf(params);
  if (!types.success || ask === null) return badRequest();
  return answering(async () => {
    const access = await readRouteAccess(req, (await ctx.params).tenant);
    if (access instanceof Response) return access;
    const typeOf = (name: string) => getType(access.tenant.slug, name);
    const { options, truncated } = await listReferenceOptions(access.client, access.tenant.id, types.data, (name) => {
      const type = typeOf(name);
      return type ? previewMediaPath(type) : null;
    }, ask);
    // A text may link to entries of several types, a page there is one of among them: that one goes by its label.
    const structure = getModule(access.tenant.slug)?.structure ?? [];
    const named = options.map((option) => ({ ...option, title: singleName(structure, option.type) ?? option.title }));
    return readAnswer({ options: named, truncated, facets: [...new Set(types.data.flatMap((name) => facetsOf(typeOf(name))))] });
  });
}

type Choices = { options?: readonly { label: string }[]; of?: Choices };

/** What a visual picker can narrow the entries by: the labels a type's short fact (`preview.detail`) is made of, when it is chosen from a list. */
function facetsOf(type: ReturnType<typeof getType>): string[] {
  const key = type?.preview.detail;
  const field = key === undefined ? undefined : (type!.fields as Record<string, Choices>)[key];
  return (field?.options ?? field?.of?.options ?? []).map((o) => o.label);
}
