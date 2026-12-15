import { z } from 'zod';
import { badRequest, fromThisOrigin, readAnswer } from '@/editor/server/read-route';
import { historyPublishersAsEditor } from '@/privileged/editors/publishers-route';

// Who published the revisions in one entry's history (decision 95): `?entry=` names the entry, never
// an account, and the answer holds only accounts its revisions name. A GET, so the history panel stays
// out of the queue Next.js keeps for server actions. Any signed-in user can call it with any address:
// privileged/editors verifies the session (401), requires an active tenant the editor is a member of
// (404) and reads the revisions with the editor's own session; an entry of another tenant has none
// there. Private to the editor and never stored; no error text. `account` is a name no content type
// can have (RESERVED_TYPE_NAMES).
export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ tenant: string }> }): Promise<Response> {
  if (!fromThisOrigin(req)) return readAnswer({ error: 'forbidden' }, 403);
  const entry = z.uuid().safeParse(new URL(req.url).searchParams.get('entry'));
  if (!entry.success) return badRequest();
  try {
    const answer = await historyPublishersAsEditor((await ctx.params).tenant, entry.data);
    if (!answer.ok) return answer.code === 'auth' ? readAnswer({ error: 'auth' }, 401) : readAnswer({ error: 'not_found' }, 404);
    return readAnswer({ publishers: answer.publishers });
  } catch (error) {
    // Our own errors hold a function's name and a code, never a name or an address.
    console.error("[editors] a history's publishers could not be read:", error instanceof Error ? error.message.slice(0, 200) : 'unknown error');
    return readAnswer({ error: 'error' }, 500);
  }
}
