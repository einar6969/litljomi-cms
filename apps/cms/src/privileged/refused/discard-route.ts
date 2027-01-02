import 'server-only';
import { hasSession } from '@/editor/server/entry-context';
import { assetIdShape } from '@/editor/media/asset-metadata';
import { createEditorClient } from '@/lib/supabase/server';
import { isActive, resolveTenant } from '@/lib/tenant';
import { createAdminClient } from '../admin-client';
import { discardRefused } from './discard';

/**
 * The entry for the upload's server action (`app/(editor)/t/[tenant]/asset-actions.ts`), the only file
 * outside privileged/ that may import it. It verifies the session and resolves the active tenant with it,
 * and only then may ./discard.ts make the secret-key client. It never throws and answers nothing: the editor
 * is told of the refusal the same way whether or not the object could be removed. A failure is logged,
 * without the file's name or anything in it, and the sweep removes the object after a day.
 */
export async function discardRefusedUpload(tenantSlug: string, assetId: string, filename: string): Promise<void> {
  try {
    const editor = await createEditorClient();
    if (!assetIdShape.safeParse(assetId).success || !(await hasSession(editor))) return;
    const tenant = await resolveTenant(editor, tenantSlug);
    if (!tenant || !isActive(tenant)) return;
    await discardRefused({ editor, admin: createAdminClient }, tenant, assetId, filename);
  } catch (error) {
    console.error('[cms-refused-upload] a refused file was not removed:', error instanceof Error ? error.message : 'unknown error');
  }
}
