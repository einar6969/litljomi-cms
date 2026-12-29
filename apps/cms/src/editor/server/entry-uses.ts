import 'server-only';
import { isSingleton } from '@litljomi/cms-schema';
import { z } from 'zod';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getModule, getType } from '@/modules/registry';
import { entryHref } from '../entry-url';

/** An entry that refers to this one, as the editor shows it: which of its two versions does, and a way there. */
export type EntryUse = { entryId: string; href: string; title: string | null; typeLabel: string; published: boolean; draft: boolean };

const rows = z.array(z.object({ entry_id: z.string(), type: z.string(), title: z.string().nullable(), where: z.enum(['draft', 'published']) }));

/**
 * The entries that refer to this one (ST-06; `api.entry_uses`), with the editor's own session: RLS
 * decides what is visible. One per entry, whether its draft refers to this one, its published
 * version or both; the entry itself is left out. By title, untitled ones last. Null when the read
 * fails: that is not "none", and the page says so.
 */
export async function readEntryUses(client: SupabaseClient, tenantSlug: string, entryId: string): Promise<EntryUse[] | null> {
  try {
    const { data, error } = await client.rpc('entry_uses', { p_entry_id: entryId });
    const parsed = error ? null : rows.safeParse(data);
    if (!parsed?.success) {
      console.error('[editor] the entries that refer to this one could not be read:', error?.code ?? 'unexpected answer');
      return null;
    }
    const uses = new Map<string, EntryUse>();
    const manifest = getModule(tenantSlug);
    const single = (type: string) => manifest !== undefined && isSingleton(manifest, type);
    for (const row of parsed.data) {
      if (row.entry_id === entryId) continue;
      const use = uses.get(row.entry_id) ?? {
        entryId: row.entry_id,
        href: entryHref(tenantSlug, row.type, { id: row.entry_id }),
        // A single page has no title: it goes by its name.
        title: row.title?.trim() || (single(row.type) ? (getType(tenantSlug, row.type)?.label ?? null) : null),
        typeLabel: getType(tenantSlug, row.type)?.label ?? row.type,
        published: false,
        draft: false,
      };
      use[row.where] = true;
      uses.set(row.entry_id, use);
    }
    return [...uses.values()].sort((a, b) => (a.title === null ? 1 : 0) - (b.title === null ? 1 : 0) || (a.title ?? '').localeCompare(b.title ?? '', 'is') || a.entryId.localeCompare(b.entryId));
  } catch (error) {
    console.error('[editor] the entries that refer to this one could not be read:', error instanceof Error ? error.message : 'unknown error');
    return null;
  }
}
