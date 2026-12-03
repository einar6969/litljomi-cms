import 'server-only';
import { createEditorClient } from '@/lib/supabase/server';
import { createAdminClient } from '../admin-client';
import { purgeTrashed, type PurgeAnswer } from './purge';

export type { PurgeAnswer, PurgeOutcome, PurgeResult, TrashUseRow } from './purge';

/**
 * The entry for the trash's server actions (`app/(editor)/t/[tenant]/trash-actions.ts`), the only
 * file outside privileged/ that may import it: the editor's client from the request cookies, and
 * the secret-key client as a factory that `purgeTrashed` calls only once its checks have passed.
 */
export async function purgeTrashedAsEditor(kind: 'entry' | 'asset', tenantId: string, ids: readonly string[]): Promise<PurgeAnswer> {
  return purgeTrashed({ editor: await createEditorClient(), admin: createAdminClient }, kind, tenantId, ids);
}
