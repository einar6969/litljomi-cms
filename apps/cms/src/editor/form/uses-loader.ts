'use client';

import { createBrowserEditorClient } from '@/lib/supabase/browser';

/**
 * How many entries refer to this one now (ST-06; `api.entry_uses`), read in the browser with the editor's
 * own session: one per entry, whichever of its versions does, and never the entry itself, as the card under
 * the form lists them (editor/server/entry-uses.ts). Null when it could not be read. Never rejects.
 */
export async function loadUsesCount(entryId: string): Promise<number | null> {
  try {
    const { data, error } = await createBrowserEditorClient().rpc('entry_uses', { p_entry_id: entryId });
    if (error || !Array.isArray(data)) return null;
    const ids = (data as { entry_id?: unknown }[]).map((row) => row?.entry_id);
    if (!ids.every((id) => typeof id === 'string')) return null;
    return new Set(ids.filter((id) => id !== entryId)).size;
  } catch {
    return null;
  }
}
