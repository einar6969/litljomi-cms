import 'server-only';
import { createEditorClient } from '@/lib/supabase/server';
import type { HistoryCursor } from '@/editor/history';
import { createAdminClient } from '../admin-client';
import { historyPublishers, type PublishersAnswer } from './editors';

/**
 * The entry for the route that names a history's publishers (decision 95), the only file outside
 * privileged/ that may import it (eslint.config.mjs). Apart from editors-route.ts, so that the route
 * can't reach the list of editors with their addresses, or the invitations.
 */
export const historyPublishersAsEditor = async (slug: string, entryId: string, before: HistoryCursor | null = null): Promise<PublishersAnswer> =>
  historyPublishers({ editor: await createEditorClient(), admin: createAdminClient }, slug, entryId, before);
