'use server';

import { z } from 'zod';
import { hasSession, loadEntryContext } from '@/editor/server/entry-context';
import { readEntryDetail } from '@/editor/server/entry-detail';
import { pagesBeside } from '@/editor/server/preview-pages';
import { createEditorClient } from '@/lib/supabase/server';

const entryId = z.uuid();

/**
 * The other pages the entry's preview shows it on (`pagesBeside`), read again for a form that is open:
 * its date was saved, or it was published, and it may stand on other pages now. An endpoint any signed-in
 * user can call: it uses only the editor's own session, and RLS decides. Null when they can't be read.
 */
export async function previewPagesAction(entryIdArg: string): Promise<string[] | null> {
  const args = entryId.safeParse(entryIdArg);
  if (!args.success) return null;
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return null;
    const context = await loadEntryContext(client, args.data);
    if (!context) return null;
    const { data: entry } = await readEntryDetail(client, context.entryId, context.tenantId);
    if (!entry) return null;
    return await pagesBeside(client, { id: context.tenantId, slug: context.tenantSlug }, context.type, { id: context.entryId, slug: context.slug, data: entry.data });
  } catch {
    return null;
  }
}
