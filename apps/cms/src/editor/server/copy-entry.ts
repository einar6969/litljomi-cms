import 'server-only';
import { isSingleton } from '@litljomi/cms-schema';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getModule } from '@/modules/registry';
import { entryHref } from '../entry-url';
import { checksOf } from './copy-checks';
import { authOrError, loadEntryContext } from './entry-context';
import { readEntryDetail } from './entry-detail';
import { makeEntry } from './save-draft';
import { toSaveable } from './update-draft-schema';

export type CopyEntryResult = { ok: true; href: string } | { ok: false; code: 'auth' | 'error' };

/**
 * „Afrita færslu“ (WR-10; spec §5.5): a new entry with the saved draft of another, as a save would store it now
 * (`toSaveable`), read with the editor's own session. Files and linked entries stay the same ones. **It is
 * always an unpublished draft with nothing of its source's publication or history** (Einar, 2026-12-29): it is
 * made as any new entry is (`makeEntry`), which can name none of it. It takes its slug from its title, as every
 * entry does. With it are recorded the places to look over (`checksOf`).
 *
 * `key` makes it once: pressed again after an answer that was lost, it leads to the same copy. A single page
 * has its one entry, and an entry in the trash is restored before it is copied.
 */
export async function copyEntry(client: SupabaseClient, entryId: string, key: string): Promise<CopyEntryResult> {
  const context = await loadEntryContext(client, entryId);
  if (!context || isSingleton(getModule(context.tenantSlug)!, context.type.name)) return { ok: false, code: 'error' };
  const { tenantId, tenantSlug, type } = context;
  const read = await readEntryDetail(client, context.entryId, tenantId);
  if (read.error) return { ok: false, code: authOrError({ error: read.error, status: read.status }) };
  if (!read.data || read.data.status === 'archived') return { ok: false, code: 'error' };
  const source = toSaveable(type, read.data.data, read.data.schema_version);
  if (!source.ok) return { ok: false, code: 'error' };
  const made = await makeEntry(client, tenantId, type, { key, data: source.data, checks: checksOf(tenantSlug, type, source.data) });
  return made.ok ? { ok: true, href: entryHref(tenantSlug, type.name, { id: made.entryId }) } : made;
}
