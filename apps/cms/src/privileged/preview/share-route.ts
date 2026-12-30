import 'server-only';
import { createEditorClient } from '@/lib/supabase/server';
import { createAdminClient } from '../admin-client';
import { mintPreviewToken, type MintFailure } from './token';

/**
 * The entry for the editor's share actions, `app/(editor)/t/[tenant]/share-actions.ts` (architecture §7.5):
 * whether the entry's saved draft can be previewed, so that no link is made that shows nothing. It asks
 * exactly what „Forskoða“ asks, of the same session, and gives back no token.
 */
export async function draftPreviews(entryId: string): Promise<{ ok: true } | { ok: false; failure: MintFailure; fields?: string[] }> {
  const result = await mintPreviewToken({ editor: await createEditorClient(), admin: createAdminClient(), nowSeconds: () => Date.now() / 1000 }, { entryId });
  return result.ok ? { ok: true } : { ok: false, failure: result.failure, ...(result.fields && { fields: result.fields }) };
}
