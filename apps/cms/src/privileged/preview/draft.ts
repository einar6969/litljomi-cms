import 'server-only';
import { ProjectionError, UpcastError, type ContentType } from '@litljomi/cms-schema';
import type { Bundle } from '@litljomi/cms-sdk';
import { previewSlug } from '@/lib/preview-pages';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getModule } from '@/modules/registry';
import { supabaseReleaseStorage, type ReleaseStorage } from '../worker/build-release';
import { buildProjectionContext, type ContextAsset, type ContextEntry } from '../worker/projection-context';
import { callRpc } from '../worker/rpc';
import { fillDraft } from './fill';

/**
 * Whether an entry's saved draft can be previewed, and what the preview then shows (architecture §7.5).
 * The token route and the preview endpoint both ask `judgeDraft`, with the same reads and against the
 * same delivered release, so neither accepts a draft the other refuses. The endpoint asks again on every
 * request, since the draft may have been saved since the token was made.
 */

export type DraftAsset = Omit<ContextAsset, 'public_path'> & { original_path: string; archived: boolean };

/** The answer of `api.worker_preview_draft`: the entry, its draft as it is saved now, and the files the draft names. */
export type DraftRead = {
  entry: { id: string; type: string; slug: string | null; archived: boolean; first_published_at: string | null; last_published_at: string | null };
  draft: { data: unknown; version: number; schema_version: number };
  assets: DraftAsset[];
};

export type Judged =
  | {
      ok: true;
      type: ContentType;
      /** The entry's address: its own, or the temporary one of an entry that has none (`previewSlug`). */
      slug: string | null;
      title: string | null;
      sortAt: string | null;
      /** The draft as the site is given it, its gaps marked (`fillDraft`). */
      data: Record<string, unknown>;
    }
  /** `details`: codes and places, never a value. `fields`: the keys of the top-level fields at fault, once each. */
  | { ok: false; details: Record<string, unknown>; fields: string[] };

/** An entry's draft and what it names, or null when the entry is not the tenant's. */
export const readDraft = (db: SupabaseClient, tenantId: string, entryId: string): Promise<DraftRead | null> =>
  callRpc<DraftRead | null>(db, 'worker_preview_draft', { p_tenant_id: tenantId, p_entry_id: entryId });

type ReleaseRow = { id: string | null; number: number | null; bundle_path: string | null };

const DELIVERY = 'delivery';

/** The tenant's latest delivered bundle, checked to be that release's and tenant's; null before the first release. */
export async function deliveredBundle(db: SupabaseClient, storage: Pick<ReleaseStorage, 'download'> | undefined, tenantId: string, slug: string): Promise<Bundle | null> {
  const release = await callRpc<ReleaseRow | null>(db, 'worker_previous_release', { p_tenant_id: tenantId });
  if (release?.id == null) return null;
  if (!release.bundle_path) throw new Error(`delivered release ${String(release.number)} has no bundle path`);
  const bundle = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await (storage ?? supabaseReleaseStorage(db)).download(DELIVERY, release.bundle_path))) as Bundle;
  if (bundle?.format !== 1 || bundle.tenant !== slug || bundle.release !== release.number) {
    throw new Error(`bundle ${release.bundle_path} is not release ${String(release.number)} of the tenant`);
  }
  return bundle;
}

/** What a site is given the draft's files as. Without it they stay unresolved, which decides nothing about the draft. */
export type DraftMedia = { assets: ContextAsset[]; mediaUrl: (path: string) => string; localMediaOrigin: string | null };

const NO_MEDIA: DraftMedia = { assets: [], mediaUrl: () => '', localMediaOrigin: null };

/**
 * `read` is the entry's draft (not archived), `bundle` the tenant's delivered release. A reference
 * resolves to the release's entries and the draft itself. One to an entry that is not published is
 * null, and a link to it in a text is plain words, as in a release that has lost the entry: every site
 * takes that form, and the reference's own field in the editor says why.
 */
export function judgeDraft(tenant: string, read: DraftRead, bundle: Bundle | null, media: DraftMedia = NO_MEDIA): Judged {
  const module = getModule(tenant);
  const type = module?.types.find((candidate) => candidate.name === read.entry.type);
  if (!module || !type) return { ok: false, details: { code: 'unknown_type' }, fields: [] };
  let stored: unknown;
  try {
    // The draft's data at its type's current version (§5.3), in memory; the stored draft is not changed.
    stored = type.upcast(read.draft.data, read.draft.schema_version);
  } catch (error) {
    return {
      ok: false,
      details: {
        code: 'upcast_failed',
        reason: error instanceof UpcastError ? error.code : 'unexpected',
        draftSchemaVersion: read.draft.schema_version,
        currentSchemaVersion: type.version,
      },
      fields: [],
    };
  }
  try {
    const draft = fillDraft(type, stored);
    const slug = previewSlug(module, read.entry);
    const own: ContextEntry = { id: read.entry.id, type: type.name, slug, title: draft.title, sortAt: isoOrNull(type.queryColumns(stored).sortAt) };
    const released = Object.entries(bundle?.entries ?? {}).flatMap(([name, list]) =>
      list.filter((e) => e.id !== own.id).map((e): ContextEntry => ({ id: e.id, type: name, slug: e.slug, title: e.title, sortAt: e.sortAt })),
    );
    const data = draft.project(buildProjectionContext({ module, entries: [...released, own], ...media }));
    return { ok: true, type, slug, title: own.title, sortAt: own.sortAt, data };
  } catch (error) {
    return refusal(error);
  }
}

function refusal(error: unknown): Judged {
  if (error instanceof RangeError) return { ok: false, details: { code: 'too_deep' }, fields: [] };
  if (!(error instanceof ProjectionError)) return { ok: false, details: { code: 'projection_error' }, fields: [] };
  const step = (p: PropertyKey) => (typeof p === 'symbol' ? String(p) : p);
  const fields = error.issues.map((i) => i.path[0]).filter((key): key is string => typeof key === 'string' && key !== '');
  return {
    ok: false,
    details: { code: 'projection_failed', issues: error.issues.slice(0, 20).map((i) => ({ code: i.code, path: i.path.map(step) })) },
    fields: [...new Set(fields)],
  };
}

function isoOrNull(s: string | null): string | null {
  if (s === null) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
