import 'server-only';
import { supportsDocuments } from '@litljomi/cms-schema';
import { pdfHasText } from '@/lib/pdf-text';
import { inspectPdf, looksLikePdf } from '@/lib/public-pdf';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { MyTenant } from '@/lib/tenant';
import { getModule } from '@/modules/registry';
import { cleanName, EXTENSION_BY_MIME, MEDIA_PRIVATE_BUCKET } from '../upload';
import { altTextOfImage } from './alt-metadata';
import { authOrError } from './entry-context';
import { recordFriction } from './friction';
import { inspectImage } from './image-metadata';
import { ensureThumbnail } from './thumbnail';

/**
 * A registered file: `defaultAlt` is the alt text its own metadata carried (MD-09), and `scanned` says
 * that a PDF holds no text (MD-12), which the upload then tells the editor.
 */
export type RegisterAssetResult = { ok: true; assetId: string; defaultAlt: string | null; scanned: boolean } | { ok: false; code: 'invalid' | 'auth' | 'error' | 'type' | 'size' | 'locked' };

/** A file in `media-private`: its id in the library, the name in its path, and the name the editors see. */
export type StoredOriginal = { assetId: string; path: string; filename: string; name: string | null };

/**
 * Records a stored original as a file of the library (§5.6): the one way in, for an editor's own upload
 * (`registerAssetAction`) and for a photo they take from a request's tray (`privileged/inbox/tray.ts`).
 * The caller has resolved the active tenant with the editor's session, and the path is this file's own in
 * it. The object is read back with the editor's session (Storage RLS), and its type, size, dimensions and
 * SHA-256 come from its bytes (`inspectImage`, or `inspectPdf` for a PDF): an object that is not really a
 * JPEG, PNG or WebP of at most 20 MB, or a PDF of at most 50 MB that both readers open and that has a
 * public copy, in a tenant whose module takes documents, or that is not of the type its name says, is
 * refused and never registered. `name` is the file's name as the editor had it (`cleanName`).
 * `register_upload` checks the membership and the path again. Once registered, the thumbnail is made from
 * the bytes already read, stored and recorded (`ensureThumbnail`); the registration stands whether or not
 * that succeeds.
 */
export async function registerOriginal(client: SupabaseClient, tenant: MyTenant, file: StoredOriginal): Promise<RegisterAssetResult> {
  const object = await client.storage.from(MEDIA_PRIVATE_BUCKET).download(file.path);
  if (object.error || !object.data) return { ok: false, code: 'error' };
  const bytes = new Uint8Array(await object.data.arrayBuffer());
  // Each refusal of the file is counted by its reason alone (SV-10). A locked PDF counts as `type`:
  // few modules take documents, so a reason of its own would point at their tenants.
  const refuse = (code: 'type' | 'size' | 'locked'): RegisterAssetResult => {
    recordFriction(client, 'upload_rejected', code === 'size' ? 'size' : 'type');
    return { ok: false, code };
  };
  // A PDF only where the tenant's module takes documents (LB-32): enforced here, whatever the
  // browser offered. The database and the bucket allow PDFs for every tenant.
  const pdf = looksLikePdf(bytes);
  if (pdf && !supportsDocuments(getModule(tenant.slug) ?? { types: [] })) return refuse('type');
  const kept: { copy?: Uint8Array } = {};
  const image = pdf ? await inspectPdf(bytes, kept) : await inspectImage(bytes);
  if (!image.ok) return refuse(image.reason);
  if (!file.filename.endsWith(`.${EXTENSION_BY_MIME[image.mime]}`)) return refuse('type');

  // What the file itself tells: a PDF's pages and whether it holds text, and a picture's alt text, where
  // its metadata has one. Its caption and credit are the editor's alone (decision 116.2).
  const hasText = kept.copy ? await pdfHasText(kept.copy) : null;
  const defaultAlt = pdf ? null : await altTextOfImage(bytes);

  const result = await client.rpc('register_upload', {
    p_asset_id: file.assetId,
    p_tenant_id: tenant.id,
    p_original_path: file.path,
    p_filename: file.filename,
    p_mime: image.mime,
    p_bytes: image.bytes,
    p_width: image.width,
    p_height: image.height,
    p_sha256: image.sha256,
    p_display_name: file.name === null ? null : cleanName(file.name),
    p_default_alt: defaultAlt,
    p_pages: 'pages' in image ? image.pages : null,
    p_has_text: hasText,
  });
  if (result.error) {
    // Only what the database itself refused: a service that failed refused nothing.
    if (result.error.code === 'P0001') recordFriction(client, 'upload_rejected', 'other');
    return { ok: false, code: authOrError(result) };
  }
  // A PDF has no thumbnail (no page is drawn); the library shows a document's own symbol.
  if (!pdf) {
    const asset = { id: file.assetId, tenant_id: tenant.id, original_path: file.path, thumb_path: null };
    await ensureThumbnail(client, asset, bytes).catch(() => null);
  }
  return { ok: true, assetId: file.assetId, defaultAlt, scanned: hasText === false };
}
