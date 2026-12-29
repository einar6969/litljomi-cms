import 'server-only';
import { after } from 'next/server';
import type { HelpResult } from '@/lib/help-request';
import { createEditorClient } from '@/lib/supabase/server';
import { createAdminClient } from '../admin-client';
import { requestHelp, type HelpInput } from './help';

/**
 * The entry for the „Hjálp“ dialog's server action (`app/(editor)/t/[tenant]/help-actions.ts`), the only
 * file outside privileged/ that may import it (eslint.config.mjs): the editor's client from the request
 * cookies, and the secret-key client as a factory that `requestHelp` calls only once its checks have
 * passed. The receipt goes out after the response, so the editor's answer never waits for it.
 */
export async function requestHelpAsEditor(slug: string, input: HelpInput): Promise<HelpResult> {
  return requestHelp({ editor: await createEditorClient(), admin: createAdminClient, later: (task) => after(task) }, slug, input);
}
