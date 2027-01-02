import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { MyTenant } from '@/lib/tenant';
import { entryName } from '../entry-name';
import { entryHref } from '../entry-url';
import { withFile } from '../media/image-uses';
import type { Replaced, ReplaceFailure, ReplaceFileCard, ReplacePlan, ReplaceUse } from '../media/replace';
import { usageState } from '../media/usage-state';
import { isSvgMime, previewUrl } from '../upload';
import { eachOf, editDraft, severalEntry, standingOf } from './draft-edits';
import { loadPublishProof } from './tenant-overview';

// One file in another's place, in every entry whose draft uses it (MD-02; decision 116.1). Each entry's
// draft is changed and saved on its own, with the editor's session; no file is changed or taken away, and
// nothing is published.

type FileRow = Omit<ReplaceFileCard, 'thumbUrl'> & { mime: string; original_path: string; thumb_path: string | null };

/** The entries whose drafts use the file, by title: what a replacement would change. */
async function loadReplaceUses(client: SupabaseClient, tenant: MyTenant, assetId: string): Promise<ReplaceUse[]> {
  const [usage, proof] = await Promise.all([
    client.from('asset_usage').select('entry_id, type, title, in_draft, in_published').eq('asset_id', assetId).eq('tenant_id', tenant.id).eq('in_draft', true).order('title').order('entry_id'),
    loadPublishProof(client, tenant.id),
  ]);
  if (usage.error) throw new Error(`asset_usage: ${usage.error.code}`);
  return ((usage.data ?? []) as { entry_id: string; type: string; title: string | null; in_draft: boolean; in_published: boolean }[]).map((row) => ({
    entryId: row.entry_id,
    ...entryName(tenant.slug, row.type, row.title),
    href: entryHref(tenant.slug, row.type, { id: row.entry_id }),
    state: usageState(row, proof),
  }));
}

/**
 * The two files when one may stand in the other's place, else null: both the tenant's and in its library, and
 * of one kind. An image's place takes no PDF, and a link to a PDF no image; an SVG stands in an SVG's place
 * alone, and takes no other's, since a place may take the one and not the other.
 */
async function pairOf(client: SupabaseClient, tenantId: string, from: string, to: string): Promise<{ from: FileRow; to: FileRow } | null> {
  if (from === to) return null;
  const { data, error } = await client.from('asset_list').select('id, kind, mime, filename:name, width, height, bytes, original_path, thumb_path').eq('tenant_id', tenantId).is('archived_at', null).in('id', [from, to]);
  if (error) throw new Error(`asset_list: ${error.code}`);
  const rows = (data ?? []) as unknown as FileRow[];
  const [a, b] = [rows.find((r) => r.id === from), rows.find((r) => r.id === to)];
  return a && b && a.kind === b.kind && isSvgMime(a.mime) === isSvgMime(b.mime) ? { from: a, to: b } : null;
}

export const mayReplace = async (client: SupabaseClient, tenantId: string, from: string, to: string): Promise<boolean> => (await pairOf(client, tenantId, from, to)) !== null;

/** What the dialog shows before anything is changed, or null when the one may not stand in the other's place. */
export async function loadReplacePlan(client: SupabaseClient, tenant: MyTenant, from: string, to: string): Promise<ReplacePlan | null> {
  const pair = await pairOf(client, tenant.id, from, to);
  if (pair === null) return null;
  const card = async ({ mime, original_path, thumb_path, ...file }: FileRow): Promise<ReplaceFileCard> => {
    const shown = isSvgMime(mime) ? original_path : thumb_path;
    return { ...file, thumbUrl: shown === null ? null : await previewUrl(client, shown).catch(() => null) };
  };
  const [a, b, uses] = await Promise.all([card(pair.from), card(pair.to), loadReplaceUses(client, tenant, from)]);
  return { from: a, to: b, uses };
}

/**
 * Puts `to` in `from`'s place in the drafts of the entries, wherever it stands in each: the alt text, the
 * decoration mark and the caption of the use stay (§5.6: they are the use's own). Whether an entry is
 * `ready` to be published is judged by its draft as it was **before**: only one that held nothing else
 * unpublished. The others have changes the editor has not been shown here.
 */
export async function replaceFile(client: SupabaseClient, tenant: MyTenant, from: string, to: string, entryIds: readonly string[]): Promise<Replaced> {
  const done: Replaced['done'] = [];
  const failed: ReplaceFailure[] = [];
  const results = await eachOf(entryIds, async (id) => ({
    id,
    edited: await editDraft(client, id, tenant.id, (data) => {
      const swapped = withFile(data, from, to);
      return swapped.places === 0 ? 'gone' : swapped.data;
    }).catch(() => ({ ok: false, code: 'error' }) as const),
  }));
  for (const { id, edited } of results) {
    if (!edited.ok) {
      if (edited.code !== 'gone' && edited.code !== 'same') failed.push({ entryId: id, reason: edited.code });
      continue;
    }
    const { context, before, data, version } = edited;
    // The file is in its place whatever this read says: unread, the entry is one to open.
    const standing = await standingOf(client, context, before).catch(() => 'more' as const);
    done.push(severalEntry(context, { data, schema_version: before.schema_version }, version, standing === 'same' ? 'ready' : standing === 'unpublished' ? 'unpublished' : 'more'));
  }
  return { done, failed };
}
