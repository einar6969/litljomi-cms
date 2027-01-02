import type { PickerFile } from '@/app/(editor)/t/[tenant]/asset-actions';
import type { SupabaseClient } from '@/lib/supabase/types';
import { ofKind, type PickKind } from './file-kind';
import type { IdenticalFile } from './upload-queue';
import { isSvgMime, previewUrl } from '../upload';

// The same file, already in the library (SI-09): found by its hash before anything is uploaded, with the
// editor's own session (RLS decides whose files can answer). It is advice: when it can't be read the
// file is uploaded as before, and the server derives its own hash of what arrives (§5.6). Nothing is
// merged or replaced: the editor chooses between the file there is and another copy.

/** The file's SHA-256 in lowercase hex, as `cms.assets.sha256` has it, or null where the browser can't say. */
export async function hashOf(file: Blob): Promise<string | null> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

/**
 * The tenant's file with this hash, the newest if there are several, or null: none outside the trash, or no
 * answer. `kind`: the only kind the place takes. A PDF that calls itself a picture is a PDF in the library,
 * and is left to the server to refuse.
 */
export async function identicalFile(client: SupabaseClient, tenantId: string, hash: string, kind?: 'image' | 'document'): Promise<PickerFile | null> {
  try {
    const files = client
      .from('asset_list')
      .select('id, filename:name, mime, default_alt, caption, width, height, bytes, original_path, thumb_path')
      .eq('tenant_id', tenantId)
      .eq('sha256', hash)
      .is('archived_at', null);
    const { data, error } = await (kind ? files.eq('kind', kind) : files).order('created_at', { ascending: false }).limit(1);
    const row = (data ?? [])[0] as unknown as
      | { id: string; filename: string; mime: string; default_alt: string | null; caption: string | null; width: number | null; height: number | null; bytes: number; original_path: string; thumb_path: string | null }
      | undefined;
    if (error || row === undefined) return null;
    const { default_alt: defaultAlt, mime, original_path: original, thumb_path: thumbnail, ...file } = row;
    // An SVG has no thumbnail, and is shown itself (§5.6).
    const thumbPath = isSvgMime(mime) ? original : thumbnail;
    return { ...file, defaultAlt, thumbUrl: thumbPath === null ? null : await previewUrl(client, thumbPath).catch(() => null) };
  } catch {
    return null;
  }
}

/** What a clipboard or a phone calls every picture: the same name says nothing there. */
const NAMELESS = /^image\.(?:png|jpe?g|webp)$/i;

/**
 * The tenant's file of this name and kind (an SVG's place is an SVG's alone) that an entry's draft uses, the newest if there are several, or null:
 * none, or no answer. A file no draft uses has no place to be taken, so its name raises no question. This is
 * a file of the same **name** (MD-02), whatever is in it; `identicalFile` finds the same file, whatever its name.
 */
export async function sameNameFile(client: SupabaseClient, tenantId: string, name: string | null, kind: PickKind): Promise<IdenticalFile | null> {
  if (name === null || NAMELESS.test(name)) return null;
  try {
    const named = client.from('asset_list').select('id, filename:name').eq('tenant_id', tenantId).eq('name', name);
    const files = await (ofKind(named as never, kind) as typeof named).is('archived_at', null).order('created_at', { ascending: false }).limit(20);
    const rows = (files.data ?? []) as unknown as IdenticalFile[];
    if (files.error || rows.length === 0) return null;
    const usage = await client.from('asset_usage').select('asset_id').eq('tenant_id', tenantId).eq('in_draft', true).in('asset_id', rows.map((r) => r.id));
    if (usage.error) return null;
    const used = new Set(((usage.data ?? []) as { asset_id: string }[]).map((u) => u.asset_id));
    return rows.find((r) => used.has(r.id)) ?? null;
  } catch {
    return null;
  }
}
