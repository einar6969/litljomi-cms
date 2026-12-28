import { previewMediaPath } from '@litljomi/cms-schema';
import { z } from 'zod';
import type { ActivityAnswer } from '@/editor/activity-line';
import type { People } from '@/editor/home/People';
import { parseChangesParam } from '@/editor/overview';
import { activityLines } from '@/editor/server/activity-lines';
import { answering, badRequest, readAnswer, readRouteAccess } from '@/editor/server/read-route';
import { loadOlderActivity } from '@/editor/server/tenant-overview';
import { structureLabel } from '@/editor/structure';
import { getModule, getType } from '@/modules/registry';
import { tenantPeopleAsEditor } from '@/privileged/editors/people-route';

// A page of „Virkni“ for „Sýna eldri“ on the start page (decision 111.5): `?at=` and `&key=` together
// where it starts (`ActivityCursor`; neither for the newest), and `&breytingar=1` when the page lists
// every entry that waits. A GET that only reads, so it stays out of the queue Next.js keeps for server
// actions. Any signed-in user can call it with any address: the query is validated (400), the session
// verified (401), the tenant taken from the address through `api.my_tenants` and required to be active
// (404), and the activity read with the editor's own session by a function that asks for the membership
// again. The names come from the start page's own entry to privileged/, which checks the session and the
// tenant itself; without them nobody is named. The answer is worded lines and a cursor: no account.
// Private to the editor and never stored; no error text. `account` is a name no content type can have
// (RESERVED_TYPE_NAMES).
export const dynamic = 'force-dynamic';

const cursor = z.object({ at: z.iso.datetime({ offset: true }), key: z.string().regex(/^(?:[pust]:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|a:[0-9]{1,19})$/) }).nullable();

export async function GET(req: Request, ctx: { params: Promise<{ tenant: string }> }): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const before = cursor.safeParse(params.has('at') || params.has('key') ? { at: params.get('at'), key: params.get('key') } : null);
  if (!before.success) return badRequest();
  return answering(async () => {
    const access = await readRouteAccess(req, (await ctx.params).tenant);
    if (access instanceof Response) return access;
    const { client, tenant } = access;
    const structure = getModule(tenant.slug)?.structure ?? [];
    const mediaPathOf = (type: string) => {
      const found = getType(tenant.slug, type);
      return found ? previewMediaPath(found) : null;
    };
    const [activity, people] = await Promise.all([
      loadOlderActivity(client, { tenantId: tenant.id, structure, showWaiting: parseChangesParam(params.get('breytingar')), mediaPathOf, before: before.data }),
      tenantPeopleAsEditor(tenant.slug).then(
        (answer): People => (answer.ok ? answer : { ok: false }),
        (): People => ({ ok: false }),
      ),
    ]);
    if (!activity.ok) {
      console.error('[activity] older activity could not be read:', activity.code);
      return readAnswer({ error: 'error' }, 500);
    }
    const lines = activityLines(activity.value, { people, tenantSlug: tenant.slug, structure, typeLabel: (type) => structureLabel(structure, type) ?? getType(tenant.slug, type)?.label, now: new Date() });
    return readAnswer({ lines, next: activity.value.next } satisfies ActivityAnswer);
  });
}
