import 'server-only';
import { supabaseUrl } from '@/lib/supabase/env';
import { createEditorClient } from '@/lib/supabase/server';
import { createAdminClient } from '../admin-client';
import { handleShareCardRequest } from './share-card';

/**
 * The entry for `app/api/share-card/route.ts` (ST-01): the editor's client from the request cookies and the secret-key
 * client, created only once the request has passed its own checks.
 */
export function shareCardPost(req: Request): Promise<Response> {
  return handleShareCardRequest(req, async () => ({
    editor: await createEditorClient(),
    admin: createAdminClient(),
    nowSeconds: () => Date.now() / 1000,
    storageOrigin: new URL(supabaseUrl()).origin,
  }));
}
