import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { MyTenant } from '@/lib/tenant';
import { getModule, getType } from '@/modules/registry';
import { entryName } from '../entry-name';
import { entryHref } from '../entry-url';
import { describeFields } from '../form/descriptors';
import { ROUND_SIZE, useId, type AltItem, type AltRound, type UseKey } from '../media/alt-round';
import { stepsOf } from '../media/image-uses';
import { usageState } from '../media/usage-state';
import { t } from '@/i18n/is';
import { signAssetPreviews, type AssetRow } from './asset-previews';
import { loadPublishProof } from './tenant-overview';

type UseRow = { entry_id: string; type: string; title: string | null; path: string; asset_id: string; on_site: boolean };

/** The types the tenant's module has: an entry of any other can't be opened, so its images can't be answered. */
const typesOf = (tenant: MyTenant): string[] => (getModule(tenant.slug)?.types ?? []).map((type) => type.name);

/**
 * How many images in use wait for an alt text (`api.image_use_list`): those with none that are not marked
 * as decoration (decision 116.2), in the drafts of entries outside the trash. Null when it can't be read.
 */
export async function countWaitingAlts(client: SupabaseClient, tenant: MyTenant): Promise<number | null> {
  const types = typesOf(tenant);
  if (types.length === 0) return 0;
  const { count, error } = await client.from('image_use_list').select('entry_id', { count: 'exact', head: true }).eq('tenant_id', tenant.id).eq('alt_state', 'none').in('type', types);
  return error || typeof count !== 'number' ? null : count;
}

/**
 * The next images to answer: the ones visitors meet now first, then the entries changed last, an
 * entry's images together and in their own order. `skipped`: those the editor has let pass in this session.
 * Read with the editor's session (RLS), and held to the tenant.
 */
export async function loadAltRound(client: SupabaseClient, tenant: MyTenant, skipped: readonly UseKey[] = []): Promise<AltRound> {
  const types = typesOf(tenant);
  const [listed, waiting, proof] = await Promise.all([
    client
      .from('image_use_list')
      .select('entry_id, type, title, path, asset_id, on_site')
      .eq('tenant_id', tenant.id)
      .eq('alt_state', 'none')
      .in('type', types)
      .order('on_site', { ascending: false })
      .order('entry_updated_at', { ascending: false })
      .order('entry_id', { ascending: true })
      .order('path', { ascending: true })
      .limit(ROUND_SIZE + skipped.length),
    countWaitingAlts(client, tenant),
    loadPublishProof(client, tenant.id),
  ]);
  if (listed.error) throw new Error(`image_use_list: ${listed.error.code}`);
  if (waiting === null) throw new Error('image_use_list: no count');
  const passed = new Set(skipped.map(useId));
  const uses = ((listed.data ?? []) as UseRow[]).filter((row) => !passed.has(useId({ entryId: row.entry_id, path: row.path }))).slice(0, ROUND_SIZE);

  const ids = [...new Set(uses.map((u) => u.asset_id))];
  const files = ids.length === 0 ? { data: [], error: null } : await client.from('asset_list').select('id, tenant_id, original_path, thumb_path, default_alt, focal_x, focal_y').eq('tenant_id', tenant.id).in('id', ids);
  if (files.error) throw new Error(`asset_list: ${files.error.code}`);
  const previews = await signAssetPreviews(client, (files.data ?? []) as AssetRow[]);

  const items = uses.map((use): AltItem => {
    const preview = previews[use.asset_id];
    const own = preview?.defaultAlt?.trim();
    return {
      entryId: use.entry_id,
      path: use.path,
      assetId: use.asset_id,
      ...entryName(tenant.slug, use.type, use.title),
      place: placeOf(tenant.slug, use.type, use.path),
      href: entryHref(tenant.slug, use.type, { id: use.entry_id }),
      state: usageState({ entry_id: use.entry_id, in_draft: true, in_published: use.on_site }, proof),
      thumbUrl: preview?.url ?? null,
      defaultAlt: own ? own : null,
    };
  });
  return { items, waiting };
}

/** The field a use stands in, by its editor label without what it adds in brackets, with the item's number in a list: „Aðalmynd“, „Myndir 3“. */
export function placeOf(tenantSlug: string, typeName: string, path: string): string | null {
  const type = getType(tenantSlug, typeName);
  const [key, at] = stepsOf(path) ?? [];
  const field = type && describeFields(type).find((f) => f.key === key);
  if (!field) return null;
  const label = field.label.replace(/\s*\([^()]*\)$/, '');
  return field.kind === 'list' && typeof at === 'number' ? t.editor.list.item.replace('{label}', () => label).replace('{n}', String(at + 1)) : label;
}
