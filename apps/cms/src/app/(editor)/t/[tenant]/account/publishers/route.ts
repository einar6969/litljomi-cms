import { z } from 'zod';
import { badRequest, fromThisOrigin, readAnswer } from '@/editor/server/read-route';
import { historyPublishersAsEditor } from '@/privileged/editors/publishers-route';

// Who published and withdrew an entry, for one page of its history, and who last saved its draft
// (decisions 95 and 111): `?entry=` names the entry, `&at=` and `&id=` together where the page starts
// (`HistoryCursor`; neither for the first), never an account, and the answer holds only accounts its
// history names. A GET, so the history panel stays
// out of the queue Next.js keeps for server actions. Any signed-in user can call it with any address:
// privileged/editors verifies the session (401), requires an active tenant the editor is a member of
// (404) and reads the history with the editor's own session; an entry of another tenant has none
// there. Private to the editor and never stored; no error text. `account` is a name no content type
// can have (RESERVED_TYPE_NAMES).
const cursor = z.object({ at: z.iso.datetime({ offset: true }), id: z.uuid() }).nullable();

export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ tenant: string }> }): Promise<Response> {
  if (!fromThisOrigin(req)) return readAnswer({ error: 'forbidden' }, 403);
  const params = new URL(req.url).searchParams;
  const entry = z.uuid().safeParse(params.get('entry'));
  const before = cursor.safeParse(params.has('at') || params.has('id') ? { at: params.get('at'), id: params.get('id') } : null);
  if (!entry.success || !before.success) return badRequest();
  try {
    const answer = await historyPublishersAsEditor((await ctx.params).tenant, entry.data, before.data);
    if (!answer.ok) return answer.code === 'auth' ? readAnswer({ error: 'auth' }, 401) : readAnswer({ error: 'not_found' }, 404);
    return readAnswer({ publishers: answer.publishers, savedBy: answer.savedBy, draftVersion: answer.draftVersion });
  } catch (error) {
    // Our own errors hold a function's name and a code, never a name or an address.
    console.error("[editors] a history's publishers could not be read:", error instanceof Error ? error.message.slice(0, 200) : 'unknown error');
    return readAnswer({ error: 'error' }, 500);
  }
}
