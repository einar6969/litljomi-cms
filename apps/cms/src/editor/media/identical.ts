import type { PickerFile } from '@/app/(editor)/t/[tenant]/asset-actions';
import type { SupabaseClient } from '@/lib/supabase/types';
import { previewUrl } from '../upload';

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
      .select('id, filename:name, default_alt, caption, width, height, bytes, thumb_path')
      .eq('tenant_id', tenantId)
      .eq('sha256', hash)
      .is('archived_at', null);
    const { data, error } = await (kind ? files.eq('kind', kind) : files).order('created_at', { ascending: false }).limit(1);
    const row = (data ?? [])[0] as unknown as
      | { id: string; filename: string; default_alt: string | null; caption: string | null; width: number | null; height: number | null; bytes: number; thumb_path: string | null }
      | undefined;
    if (error || row === undefined) return null;
    const { default_alt: defaultAlt, thumb_path: thumbPath, ...file } = row;
    return { ...file, defaultAlt, thumbUrl: thumbPath === null ? null : await previewUrl(client, thumbPath).catch(() => null) };
  } catch {
    return null;
  }
}
