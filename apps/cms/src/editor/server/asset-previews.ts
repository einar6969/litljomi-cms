import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { AssetPreview } from '../media/preview-batch';
import { isSvgPath } from '../upload';
import { signPaths } from './library';
import { ensureThumbnail } from './thumbnail';

/** What signing a file's preview needs of its `api.asset_list` row. */
export type AssetRow = {
  id: string;
  tenant_id: string;
  original_path: string;
  thumb_path: string | null;
  default_alt: string | null;
  focal_x: number | null;
  focal_y: number | null;
  /** The file's own caption, where the caller read it (the previews route does); the preview then carries it. */
  caption?: string | null;
  /** The file's size in pixels, where the caller read it (the previews route does, for MD-13); the preview then carries it. */
  width?: number | null;
  height?: number | null;
};

/** Thumbnails that have to be made first are made this many at a time. */
const THUMBNAILS_AT_ONCE = 3;

/** Runs `work` over `items`, at most `limit` at a time. */
async function eachBounded<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * The editor's previews of several files of one tenant (§5.6), by file id: what
 * `assetPreviewAction` answers for one, for all of them from one read of `api.asset_list` with the
 * editor's session (RLS decides; every row is also filtered to the given tenant, which the caller
 * resolved through `api.my_tenants`) and one signing of their thumbnails, valid 600 seconds. Each
 * carries the file's own caption beside its default alt text, and its size in pixels, from the same
 * row: more columns of the view, under the same checks. A file
 * without a thumbnail gets one first (`ensureThumbnail`), a few at a time. A file whose thumbnail
 * cannot be made or signed is shown by its original (`thumbnail: false`), signed in one more call. An SVG
 * always is, and its size is left out: no number of pixels is too few for it.
 * A file the editor cannot see, or that cannot be signed at all, is absent. A database error is
 * thrown with its code only.
 */
export async function loadAssetPreviews(client: SupabaseClient, tenantId: string, ids: readonly string[]): Promise<Record<string, AssetPreview>> {
  const { data, error } = await client.from('asset_list').select('id, tenant_id, original_path, thumb_path, default_alt, focal_x, focal_y, caption, width, height').eq('tenant_id', tenantId).in('id', [...ids]);
  if (error) throw new Error(`asset_list: ${error.code}`);
  // The filter again, on what came back: nothing of another tenant is ever signed here.
  const rows = ((data ?? []) as AssetRow[]).filter((row) => row.tenant_id === tenantId && ids.includes(row.id));
  return signAssetPreviews(client, rows);
}

/**
 * The previews of rows already read, as `loadAssetPreviews` answers them. The rows are the caller's to
 * hold to the tenant. A file that can't be signed at all is absent, which says nothing of whether it
 * exists: the row does.
 */
export async function signAssetPreviews(client: SupabaseClient, rows: readonly AssetRow[]): Promise<Record<string, AssetPreview>> {
  const thumbPaths = new Map<string, string>();
  for (const row of rows) if (row.thumb_path !== null) thumbPaths.set(row.id, row.thumb_path);
  await eachBounded(rows.filter((row) => row.thumb_path === null), THUMBNAILS_AT_ONCE, async (row) => {
    const made = await ensureThumbnail(client, row).catch(() => null);
    if (made?.ok) thumbPaths.set(row.id, made.path);
  });

  const thumbUrls = await signPaths(client, [...thumbPaths.values()]);
  const thumbUrlOf = (row: AssetRow): string | null => thumbUrls.get(thumbPaths.get(row.id) ?? '') ?? null;
  const originalUrls = await signPaths(client, rows.filter((row) => thumbUrlOf(row) === null).map((row) => row.original_path));

  const previews: Record<string, AssetPreview> = {};
  for (const row of rows) {
    const thumbUrl = thumbUrlOf(row);
    const url = thumbUrl ?? originalUrls.get(row.original_path);
    if (url)
      previews[row.id] = {
        url,
        thumbnail: thumbUrl !== null,
        defaultAlt: row.default_alt,
        focalX: row.focal_x,
        focalY: row.focal_y,
        ...(row.caption === undefined ? {} : { caption: row.caption }),
        ...(row.width === undefined || row.height === undefined || isSvgPath(row.original_path) ? {} : { width: row.width, height: row.height }),
      };
  }
  return previews;
}
