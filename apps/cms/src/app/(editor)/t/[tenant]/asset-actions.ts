'use server';

import { supportsDocuments, supportsSvg } from '@litljomi/cms-schema';
import { z } from 'zod';
import { MAX_QUERY_LENGTH } from '@/editor/entry-list-filter';
import { PICK_KINDS, takesSvg, type PickKind } from '@/editor/media/file-kind';
import { MAX_LIBRARY_PAGE } from '@/editor/media/library-filter';
import { authOrError, failureAmong, hasSession } from '@/editor/server/entry-context';
import { countLibraryFiles, loadPickerFiles, type PickerFilter } from '@/editor/server/library';
import { registerOriginal, type RegisterAssetResult } from '@/editor/server/register-original';
import { ensureThumbnail } from '@/editor/server/thumbnail';
import { cleanName, isSvgPath, previewUrl, SAFE_FILENAME } from '@/editor/upload';
import { getModule } from '@/modules/registry';
import {
  assetChangeShape,
  assetDetailsChangeShape,
  assetDetailsShape,
  assetIdShape,
  assetMetadataShape,
  mergeAssetChange,
  restoreAssetDetails,
  saveAssetDetailFields,
  saveAssetMetadata,
  type AssetChange,
  type AssetDetails,
  type AssetDetailsChange,
} from '@/editor/media/asset-metadata';
import { createEditorClient } from '@/lib/supabase/server';
import { discardRefusedUpload } from '@/privileged/refused/discard-route';
import type { SupabaseClient } from '@/lib/supabase/types';
import { isActive, resolveTenant } from '@/lib/tenant';

// Image assets (spec §5.6). Every export here is an endpoint any signed-in user can call with any
// arguments: each validates its arguments, uses only the editor's own session
// (`createEditorClient`; never the secret key) and lets Storage RLS, RLS and the `api` functions
// decide. Nothing here trusts metadata the browser could send: the server reads the uploaded
// object back and derives it. Previews are the file's thumbnail (editor/server/thumbnail.ts), made
// at registration or on the first view of an older file; an original is signed only for a file
// that cannot have one.

const MAX_PATH_LENGTH = 200;

type Failure = 'invalid' | 'auth' | 'error';

export type AssetPreviewResult =
  | { ok: true; url: string; thumbnail: boolean; defaultAlt: string | null; focalX: number | null; focalY: number | null }
  | { ok: false; code: Failure };
export type { RegisterAssetResult };
export type EnsureThumbnailResult = { ok: true; url: string } | { ok: false; code: Failure };
/** A rename: the name the file has afterwards. */
export type RenameAssetResult = { ok: true; name: string } | { ok: false; code: Failure };
export type UpdateAssetResult = { ok: true } | { ok: false; code: Failure };
/**
 * A save of a file's panel: the version it produced (null: it changed nothing) and the details it wrote,
 * as stored (trimmed, an empty text null); the others are as they were, whoever saved them.
 */
export type SaveAssetDetailsResult = { ok: true; version: number | null; saved: Partial<AssetDetails> } | { ok: false; code: Failure };
/** An undo of the panel: the version the file is at afterwards, or a conflict (the file moved on), and nothing changed. */
export type RestoreAssetDetailsResult = { ok: true; version: number } | { ok: false; code: Failure | 'version_conflict' };
/** An image as the library picker lists it: a signed URL of its thumbnail, or null when it has none yet; `caption`: the file's own. */
export type PickerFile = { id: string; filename: string; defaultAlt: string | null; caption: string | null; width: number | null; height: number | null; bytes: number; thumbUrl: string | null };
/** The picker's tab counts under the search: every file of the kind, the unused ones, and (images) those without alt text. */
export type PickerCounts = { all: number | null; unused: number | null; 'missing-alt': number | null };
export type PickerFilesResult = { ok: true; files: PickerFile[]; hasMore: boolean; counts?: PickerCounts } | { ok: false; code: Failure };

const registerArgs = z.object({
  tenantSlug: z.string(),
  assetId: assetIdShape,
  path: z.string().max(MAX_PATH_LENGTH),
  filename: z.string().regex(SAFE_FILENAME),
  name: z.string().max(1000).nullable(),
});

/**
 * Registers an original the editor has just uploaded to `media-private` (§5.6). The tenant comes
 * only from `api.my_tenants` and must be active; the path must be exactly
 * `${tenant.id}/${assetId}/${filename}`. The file is read back, judged and recorded by
 * `registerOriginal`, as every file of the library is.
 */
export async function registerAssetAction(tenantSlug: string, assetId: string, path: string, filename: string, name: string | null = null): Promise<RegisterAssetResult> {
  const args = registerArgs.safeParse({ tenantSlug, assetId, path, filename, name });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const tenant = await resolveTenant(client, args.data.tenantSlug);
    if (!tenant || !isActive(tenant)) return { ok: false, code: 'invalid' };
    if (args.data.path !== `${tenant.id}/${args.data.assetId}/${args.data.filename}`) return { ok: false, code: 'invalid' };

    return await registerOriginal(client, tenant, args.data, () => discardRefusedUpload(tenant.slug, args.data.assetId, args.data.filename));
  } catch {
    return { ok: false, code: 'error' };
  }
}

type AssetRow = {
  id: string;
  tenant_id: string;
  original_path: string;
  thumb_path: string | null;
  default_alt: string | null;
  focal_x: number | null;
  focal_y: number | null;
};

/**
 * The asset, read through `api.asset_list` with the editor's session (RLS hides another tenant's),
 * if its tenant (from the row, through `api.my_tenants`) is active; otherwise null. A database
 * error is thrown, never read as "not found".
 */
async function loadAsset(client: SupabaseClient, id: string): Promise<AssetRow | null> {
  const asset = await client.from('asset_list').select('id, tenant_id, original_path, thumb_path, default_alt, focal_x, focal_y').eq('id', id).maybeSingle();
  if (asset.error) throw new Error(`asset_list: ${asset.error.code}`);
  if (!asset.data) return null;
  const row = asset.data as AssetRow;
  const tenant = await client.from('my_tenants').select('id, status').eq('id', row.tenant_id).maybeSingle();
  if (tenant.error) throw new Error(`my_tenants: ${tenant.error.code}`);
  return isActive(tenant.data) ? row : null;
}

/**
 * The editor's preview of an asset (§5.6): a signed URL, valid for 600 seconds, of its thumbnail in
 * `media-private`, with its default alt text and focal point. The tenant comes from the asset. A
 * file without a thumbnail (uploaded before thumbnails existed) gets one now (`ensureThumbnail`).
 * Only a file that cannot have one (over the pixel cap, undecodable) or whose thumbnail cannot be
 * stored or signed is shown by its original; `thumbnail` says which it is.
 */
export async function assetPreviewAction(id: string): Promise<AssetPreviewResult> {
  const args = assetIdShape.safeParse(id);
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const asset = await loadAsset(client, args.data);
    if (!asset) return { ok: false, code: 'error' };
    const thumbnail = await ensureThumbnail(client, asset).catch(() => null);
    const thumbUrl = thumbnail?.ok ? await previewUrl(client, thumbnail.path) : null;
    const url = thumbUrl ?? (await previewUrl(client, asset.original_path));
    if (!url) return { ok: false, code: 'error' };
    return { ok: true, url, thumbnail: thumbUrl !== null, defaultAlt: asset.default_alt, focalX: asset.focal_x, focalY: asset.focal_y };
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * A signed URL of the asset's thumbnail, made, stored and recorded first if it has none
 * (`ensureThumbnail`), for a view that asks for each visible file without one, one after another
 * (the library, docs-1.0:docs/plans/media-library.md section 5). Never an original, but for an SVG, which has
 * no thumbnail and is shown as it is: a file that cannot have a thumbnail answers the generic error and keeps its icon. The tenant comes from the asset.
 */
export async function ensureThumbnailAction(id: string): Promise<EnsureThumbnailResult> {
  const args = assetIdShape.safeParse(id);
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const asset = await loadAsset(client, args.data);
    if (!asset) return { ok: false, code: 'error' };
    const thumbnail = isSvgPath(asset.original_path) ? { ok: true as const, path: asset.original_path } : await ensureThumbnail(client, asset);
    if (!thumbnail.ok) return { ok: false, code: thumbnail.code };
    const url = await previewUrl(client, thumbnail.path);
    if (!url) return { ok: false, code: 'error' };
    return { ok: true, url };
  } catch {
    return { ok: false, code: 'error' };
  }
}

const updateArgs = z.object({ id: assetIdShape, change: assetChangeShape });

/**
 * Changes an asset's focal point (both coordinates in 0..1, or null to remove it), its default alt
 * text, or both, through `api.update_asset` (§4.6, §5.6), which finds the row under RLS. A part the
 * change leaves out keeps the value just read from `api.asset_list`. The tenant comes from the
 * asset and must be active.
 */
export async function updateAssetAction(id: string, change: AssetChange): Promise<UpdateAssetResult> {
  const args = updateArgs.safeParse({ id, change });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const asset = await loadAsset(client, args.data.id);
    if (!asset) return { ok: false, code: 'error' };
    const metadata = assetMetadataShape.safeParse(mergeAssetChange(asset, args.data.change));
    if (!metadata.success) return { ok: false, code: 'error' };
    const { error, status } = await saveAssetMetadata(client, metadata.data);
    if (error) return { ok: false, code: authOrError({ error, status }) };
    return { ok: true };
  } catch {
    return { ok: false, code: 'error' };
  }
}

const detailsArgs = z.object({ id: assetIdShape, change: assetDetailsChangeShape });

/**
 * Saves what the editor changed in a file's panel (stage 6) through `api.save_asset_detail_fields`
 * (§4.6), which writes only the details named, in one statement under the row's lock, and returns the
 * version the save produced, which the panel's undo is guarded by (undo-chain.ts). Nothing is read
 * first: a detail the editor did not change keeps the row's own value, so another editor's change to it
 * stands, and the panel sees a version it did not expect and offers no undo. Texts are trimmed, an
 * empty one cleared. The tenant comes from the asset's row (RLS) and must be active.
 */
export async function saveAssetDetailsAction(id: string, change: AssetDetailsChange): Promise<SaveAssetDetailsResult> {
  const args = detailsArgs.safeParse({ id, change });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const result = await saveAssetDetailFields(client, args.data.id, args.data.change);
    if (result.error) return { ok: false, code: authOrError({ error: result.error, status: result.status }) };
    return { ok: true, version: typeof result.data === 'number' ? result.data : null, saved: args.data.change };
  } catch {
    return { ok: false, code: 'error' };
  }
}

const restoreArgs = z.object({ id: assetIdShape, expectedVersion: z.number().int().min(1), details: assetDetailsShape });

/**
 * The undo of one field of a file's panel (stage 6): all five details as the panel holds them, that
 * field's earlier value among them, through `api.restore_asset_details`, which applies them only while
 * the file is at exactly `expectedVersion` (`version_conflict` otherwise: nothing changes) and refuses
 * while the switch `asset_undo` is off for the tenant (the generic error). The tenant comes from the
 * asset, which RLS hides unless the caller is a member.
 */
export async function restoreAssetDetailsAction(id: string, expectedVersion: number, details: AssetDetails): Promise<RestoreAssetDetailsResult> {
  const args = restoreArgs.safeParse({ id, expectedVersion, details });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const result = await restoreAssetDetails(client, args.data.id, args.data.expectedVersion, args.data.details);
    if (result.error) return { ok: false, code: failureAmong({ error: result.error, status: result.status }, ['version_conflict']) };
    return typeof result.data === 'number' ? { ok: true, version: result.data } : { ok: false, code: 'error' };
  } catch {
    return { ok: false, code: 'error' };
  }
}

const pickerArgs = z.object({
  tenantSlug: z.string(),
  q: z.string().max(MAX_QUERY_LENGTH),
  page: z.number().int().min(1).max(MAX_LIBRARY_PAGE),
  kind: z.enum(PICK_KINDS),
  filter: z.enum(['unused', 'missing-alt']).nullable(),
});

/**
 * The library in pick mode, for an image field or a list of images (docs-1.0:docs/plans/media-library.md
 * section 6.3, slice L6), with SVGs where the place takes them (`media/file-kind.ts`), or for a rich-text link to a PDF (`kind: 'document'`, LB-32): the tenant's images (or PDFs), newest first, narrowed by the search (trimmed), every
 * page of 60 up to `page`, with their thumbnails signed (`loadPickerFiles`). The tenant comes only
 * from `api.my_tenants` and must be active; RLS decides what `api.asset_list` returns. A database
 * error answers the generic error, never an empty list.
 */
export async function pickerFilesAction(
  tenantSlug: string,
  q: string,
  page: number,
  kind: PickKind = 'image',
  filter: PickerFilter | null = null,
): Promise<PickerFilesResult> {
  const args = pickerArgs.safeParse({ tenantSlug, q, page, kind, filter });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const tenant = await resolveTenant(client, args.data.tenantSlug);
    if (!tenant || !isActive(tenant)) return { ok: false, code: 'invalid' };
    // PDFs only where the module takes documents (LB-32).
    if (args.data.kind === 'document' && !supportsDocuments(getModule(tenant.slug) ?? { types: [] })) return { ok: false, code: 'invalid' };
    // SVGs only where one of the module's fields takes them (decision 122.7). `image` lists none.
    if (takesSvg(args.data.kind) && !supportsSvg(getModule(tenant.slug) ?? { types: [] })) return { ok: false, code: 'invalid' };
    // A document has no alt text: its picker has no such tab, and lists no file under it.
    const filterOf = args.data.kind === 'document' && args.data.filter === 'missing-alt' ? null : args.data.filter;
    const q = args.data.q.trim();
    const [listed, counted] = await Promise.all([
      loadPickerFiles(client, tenant.id, q, args.data.page, args.data.kind, filterOf),
      countLibraryFiles(client, tenant.id, q, args.data.kind === 'document' ? [null, 'unused'] : [null, 'unused', 'missing-alt'], args.data.kind),
    ]);
    return {
      ok: true,
      hasMore: listed.hasMore,
      counts: { all: counted[0] ?? null, unused: counted[1] ?? null, 'missing-alt': counted[2] ?? null },
      files: listed.files.map((f) => ({
        id: f.id,
        filename: f.filename,
        defaultAlt: f.default_alt,
        caption: f.caption,
        width: f.width,
        height: f.height,
        bytes: f.bytes,
        thumbUrl: f.thumb_path === null ? null : (listed.thumbUrls.get(f.thumb_path) ?? null),
      })),
    };
  } catch {
    return { ok: false, code: 'error' };
  }
}

const renameArgs = z.object({ assetId: assetIdShape, name: z.string().max(1000) });

/**
 * Renames a file as the editors see it (MD-07, `api.rename_asset`): its path, its public address and the
 * site are untouched. An empty name gives it the file's own again.
 */
export async function renameAssetAction(assetId: string, name: string): Promise<RenameAssetResult> {
  const args = renameArgs.safeParse({ assetId, name });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const result = await client.rpc('rename_asset', { p_asset_id: args.data.assetId, p_name: cleanName(args.data.name) });
    if (result.error) return { ok: false, code: authOrError(result) };
    return typeof result.data === 'string' ? { ok: true, name: result.data } : { ok: false, code: 'error' };
  } catch {
    return { ok: false, code: 'error' };
  }
}
