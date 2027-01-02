import 'server-only';
import { supportsDocuments, supportsSvg } from '@litljomi/cms-schema';
import { pdfHasText } from '@/lib/pdf-text';
import { inspectPdf, looksLikePdf } from '@/lib/public-pdf';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { MyTenant } from '@/lib/tenant';
import { getModule } from '@/modules/registry';
import { cleanName, EXTENSION_BY_MIME, isSvgPath, MEDIA_PRIVATE_BUCKET, svgRefusal, type SvgRefusal } from '../upload';
import { altTextOfImage } from './alt-metadata';
import { authOrError } from './entry-context';
import { recordFriction } from './friction';
import { inspectImage, inspectSvg } from './image-metadata';
import { typeOf } from './image-structure';
import { ensureThumbnail } from './thumbnail';

/**
 * A registered file: `defaultAlt` is the alt text its own metadata carried (MD-09), and `scanned` says
 * that a PDF holds no text (MD-12), which the upload then tells the editor.
 */
export type RegisterAssetResult = { ok: true; assetId: string; defaultAlt: string | null; scanned: boolean } | { ok: false; code: 'invalid' | 'auth' | 'error' | 'type' | 'size' | 'locked' | SvgRefusal };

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
 *
 * **An SVG** (a name that ends in `.svg`; decision 122.7) is read by the CMS's own reader, in a tenant whose
 * module takes them, and by nothing else. Unlike any other file it could run if it were opened, so what the
 * reader refuses doesn't stay in Storage: `discard`, which the caller gives since no editor may delete there,
 * is called for a refused SVG, and for a refused file that is by its first bytes none of the other kinds,
 * whatever it is called. The refusal is the same whether or not that succeeds.
 */
export async function registerOriginal(client: SupabaseClient, tenant: MyTenant, file: StoredOriginal, discard: () => Promise<void> = async () => {}): Promise<RegisterAssetResult> {
  const object = await client.storage.from(MEDIA_PRIVATE_BUCKET).download(file.path);
  if (object.error || !object.data) return { ok: false, code: 'error' };
  const bytes = new Uint8Array(await object.data.arrayBuffer());
  // Each refusal of the file is counted by its reason alone (SV-10). A locked PDF counts as `type`:
  // few modules take documents, so a reason of its own would point at their tenants.
  const refuse = (code: 'type' | 'size' | 'locked' | SvgRefusal): RegisterAssetResult => {
    recordFriction(client, 'upload_rejected', code === 'size' || code === 'svg-size' ? 'size' : 'type');
    return { ok: false, code };
  };
  // An SVG by its name, whatever it holds: what the reader doesn't take goes, and nothing else looks at it.
  if (isSvgPath(file.filename)) {
    const read = supportsSvg(getModule(tenant.slug) ?? { types: [] }) ? inspectSvg(bytes) : null;
    if (!read?.ok) {
      await discard();
      return refuse(read === null ? 'type' : svgRefusal(read.reason));
    }
    return record(client, tenant, file, { ...read, defaultAlt: null, pages: null, hasText: null });
  }
  // A PDF only where the tenant's module takes documents (LB-32): enforced here, whatever the
  // browser offered. The database and the bucket allow PDFs for every tenant.
  const pdf = looksLikePdf(bytes);
  if (pdf && !supportsDocuments(getModule(tenant.slug) ?? { types: [] })) return refuse('type');
  const kept: { copy?: Uint8Array } = {};
  const image = pdf ? await inspectPdf(bytes, kept) : await inspectImage(bytes);
  if (!image.ok) {
    // Of no kind the library has, by its first bytes: markup under another name, perhaps.
    if (!pdf && typeOf(bytes) === null) await discard();
    return refuse(image.reason);
  }
  if (!file.filename.endsWith(`.${EXTENSION_BY_MIME[image.mime]}`)) return refuse('type');

  // What the file itself tells: a PDF's pages and whether it holds text, and a picture's alt text, where
  // its metadata has one. Its caption and credit are the editor's alone (decision 116.2).
  const hasText = kept.copy ? await pdfHasText(kept.copy) : null;
  const defaultAlt = pdf ? null : await altTextOfImage(bytes);

  const registered = await record(client, tenant, file, { ...image, defaultAlt, pages: 'pages' in image ? image.pages : null, hasText });
  // A PDF has no thumbnail (no page is drawn); the library shows a document's own symbol.
  if (registered.ok && !pdf) {
    const asset = { id: file.assetId, tenant_id: tenant.id, original_path: file.path, thumb_path: null };
    await ensureThumbnail(client, asset, bytes).catch(() => null);
  }
  return registered;
}

/** What is recorded of a file, all of it derived from its bytes. */
type Facts = { mime: string; bytes: number; width: number | null; height: number | null; sha256: string; defaultAlt: string | null; pages: number | null; hasText: boolean | null };

/** Writes the file's row, through the function that checks the membership and the path again. */
async function record(client: SupabaseClient, tenant: MyTenant, file: StoredOriginal, facts: Facts): Promise<RegisterAssetResult> {
  const result = await client.rpc('register_upload', {
    p_asset_id: file.assetId,
    p_tenant_id: tenant.id,
    p_original_path: file.path,
    p_filename: file.filename,
    p_mime: facts.mime,
    p_bytes: facts.bytes,
    p_width: facts.width,
    p_height: facts.height,
    p_sha256: facts.sha256,
    p_display_name: file.name === null ? null : cleanName(file.name),
    p_default_alt: facts.defaultAlt,
    p_pages: facts.pages,
    p_has_text: facts.hasText,
  });
  if (result.error) {
    // Only what the database itself refused: a service that failed refused nothing.
    if (result.error.code === 'P0001') recordFriction(client, 'upload_rejected', 'other');
    return { ok: false, code: authOrError(result) };
  }
  return { ok: true, assetId: file.assetId, defaultAlt: facts.defaultAlt, scanned: facts.hasText === false };
}
