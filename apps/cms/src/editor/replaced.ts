import type { SupabaseClient } from '@/lib/supabase/types';

/** The search parameter the entry page is opened with after a replaced draft was taken back, so it can say so: the copy's id. */
export const TAKEN_PARAM = 'taken';

/** A draft that something else replaced, kept for seven days (spec §5.5), without its document. */
export type ReplacedDraft = {
  id: string;
  /** The version the draft had. */
  draft_version: number;
  /** What replaced it. `other`: a write that is none of the editor's. */
  reason: 'restore' | 'conflict' | 'take_back' | 'other';
  /** When it was last saved. */
  saved_at: string;
  replaced_at: string;
  expires_at: string;
};

const COLUMNS = 'id, draft_version, reason, saved_at, replaced_at, expires_at';

/** The panel lists the newest; more within seven days is nobody's ordinary week. */
const MOST = 50;

/**
 * The entry's replaced drafts that are still kept, the latest replaced first, read with the editor's own
 * session (`api.replaced_draft_list`): on the server with the page, in the browser as the history opens
 * and after „Halda minni útgáfu“. A database error is thrown, with its code only.
 */
export async function readReplaced(client: SupabaseClient, tenantId: string, entryId: string): Promise<ReplacedDraft[]> {
  const { data, error } = await client
    .from('replaced_draft_list')
    .select(COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('entry_id', entryId)
    .order('replaced_at', { ascending: false })
    .order('draft_version', { ascending: false })
    .limit(MOST);
  if (error) throw new Error(`replaced_draft_list: ${error.code}`);
  return (data ?? []) as ReplacedDraft[];
}

/** Whether the draft that stood at exactly `version` is among those kept: only then may the editor be told that it is. */
export const keepsVersion = (replaced: readonly ReplacedDraft[], version: number): boolean => replaced.some((r) => r.draft_version === version);
