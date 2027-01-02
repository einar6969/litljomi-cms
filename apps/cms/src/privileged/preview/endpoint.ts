import 'server-only';
import { entryContentHash, isManuallyOrdered, isSingleton } from '@litljomi/cms-schema';
import { markPreviewTexts, readUnverifiedPreviewClaims, verifyPreviewToken, withoutPreviewMarks, type Bundle, type BundleEntry, type BundlePreview } from '@litljomi/cms-sdk';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { ReleaseStorage } from '../worker/build-release';
import { localStackOrigin, type ContextAsset } from '../worker/projection-context';
import { callRpc } from '../worker/rpc';
import { toBeSaved } from '@/editor/upload';
import { MEDIA_PRIVATE, privateMediaPath } from '../worker/storage-paths';
import { entryHref } from '@/editor/entry-url';
import { withPreviewed } from '@/lib/preview-pages';
import { structureLabel } from '@/editor/structure';
import { getModule } from '@/modules/registry';
import { deliveredBundle, judgeDraft, readDraft, type DraftAsset, type DraftRead } from './draft';
import { sharedPreviewById } from './shared';
import { textPlaces } from './site-places';

/**
 * The preview endpoint (spec §7.5; plan M3-11): `GET /api/preview/{tenant}` with a preview
 * token from the token route (M3-10) as `Authorization: Bearer <token>`. In draft mode the site's
 * SDK fetches its content here (M3-12).
 *
 * The token's shape, expiry and tenant claim are checked before any RPC; then the token is
 * verified with the preview secrets of the path's tenant's sites: a token of
 * another tenant is signed with another secret and is refused, and so is one whose `tenant` claim
 * is not the path's. Nothing about a draft is read before that. Token minting is the
 * authorization check for preview (§7.5): the endpoint returns what a valid token names and nothing
 * else.
 *
 * The response is the tenant's latest delivered release (the published content, as public as it
 * is in the delivery bucket) with the token's entry overlaid: its draft as it is saved now, upcast
 * and projected like a release (§7.1, §7.2), replacing the entry's published record or added to its
 * type. The token covers the entry until it expires, so a preview follows the editor's later saves;
 * its `draft_version` says which version it was made from and limits nothing (decision 96). A token made
 * from a shared link names the link instead, and covers the copy frozen in it, for as long as the link is
 * open: it is asked for on every request, so closing one ends an open preview (`shared.ts`). Every
 * request judges the draft again, exactly as the token route did (`judgeDraft`): a missing text or
 * picture is marked in the page (decision 117.8), and anything else publishing would refuse the draft
 * for is refused here, whatever the token. The other entries are the release's records, less a preview's marks where
 * one was pasted into them. The draft's
 * media are short-lived signed URLs of the private originals, since they may not be public yet,
 * valid no longer than the token.
 * Never cached (`private, no-store`).
 */

/** How long the signed media URLs of a preview stay valid at most: never past the token's `exp`. */
export const PREVIEW_MEDIA_TTL_SECONDS = 600;

/** A bundle (format 1) with one entry overlaid by its draft. `release` is 0 when nothing is delivered yet. */
export type PreviewBundle = Bundle & {
  preview: BundlePreview;
};

export type PreviewDeps = {
  /** The secret-key client (`createAdminClient`). */
  admin: SupabaseClient;
  /** The current time in Unix seconds. */
  nowSeconds: () => number;
  /** Reads the delivered bundle; defaults to the admin client's Storage API. */
  storage?: Pick<ReleaseStorage, 'download'>;
  /**
   * Signed URLs for `media-private` paths, valid `expiresIn` seconds; a path that cannot be signed
   * is left out. Defaults to the admin client's `createSignedUrls`.
   */
  signMedia?: (paths: string[], expiresIn: number) => Promise<Map<string, string>>;
  mediaTtlSeconds?: number;
  /**
   * The Supabase URL the admin client and the signed URLs use. When it is http on a loopback host
   * (a local stack), the draft's media are delivered at that http address (enhancement A4);
   * otherwise, or when absent, only https media are.
   */
  stackUrl?: string;
  /** The CMS's own configured address (`publicOrigin`), never the request's. Without it the preview names no page of the CMS. */
  cmsOrigin?: URL | null;
};

export type PreviewFailure =
  /** No token, or a token that is malformed, tampered, expired, of another tenant, or for a tenant that cannot preview. */
  | 'invalid_token'
  /** The token's entry is not in the tenant, or is archived; or it names a shared link that is not open. */
  | 'not_found'
  /** The draft cannot be previewed (an unknown type, a schema it cannot be upcast from, or data refused for more than its gaps). */
  | 'draft_invalid';

export type PreviewResult =
  | { ok: true; bundle: PreviewBundle }
  | { ok: false; failure: PreviewFailure; details?: Record<string, unknown> };

type PreviewSite = { id: string; preview_url: string; preview_secret: string };

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const fail = (failure: PreviewFailure, details?: Record<string, unknown>): PreviewResult =>
  details === undefined ? { ok: false, failure } : { ok: false, failure, details };

export async function readPreview(deps: PreviewDeps, input: { tenant: string; token: string }): Promise<PreviewResult> {
  const db = deps.admin;
  const slug = input.tenant;
  if (!SLUG_RE.test(slug) || slug.length > 63) return fail('invalid_token');

  // 0. Before any RPC: the token must have its shape, be in its lifetime and name the path's
  // tenant. Not an authorization (the signature is not checked yet), only a refusal of what can
  // never be valid, so a malformed or expired token costs no database read (security review B6).
  const now = deps.nowSeconds();
  const unverified = readUnverifiedPreviewClaims({ token: input.token, nowSeconds: now });
  if (unverified === null || unverified.tenant !== slug) return fail('invalid_token');

  // 1. The token, verified with the path's tenant's preview secrets before anything else is read.
  const tenantId = await callRpc<string | null>(db, 'worker_preview_tenant', { p_slug: slug });
  if (tenantId === null) return fail('invalid_token');
  const sites = ((await callRpc<PreviewSite[] | null>(db, 'worker_preview_sites', { p_tenant_id: tenantId })) ?? []) as PreviewSite[];
  // verifyPreviewToken never uses a secret shorter than 32 characters (security review B5).
  const secrets = sites.map((s) => s.preview_secret);
  const claims = secrets.length === 0 ? null : verifyPreviewToken({ token: input.token, secrets, nowSeconds: now });
  if (claims === null || claims.tenant !== slug) return fail('invalid_token');

  // 2. What the token names. A shared link's id is asked for first: that link's frozen copy while the link is
  // open, and otherwise nothing, never the entry behind it. Any other id is an entry's, in this tenant, with
  // its draft as it is now (decision 96).
  const link = await sharedPreviewById(db, claims.entry_id);
  if (link !== null && (!link.open || link.tenant_id !== tenantId)) return fail('not_found');
  const read: DraftRead | null = link ?? (await readDraft(db, tenantId, claims.entry_id));
  if (read === null || read.entry.archived) return fail('not_found');

  // 3. The published content: the latest delivered release's bundle.
  const bundle = await deliveredBundle(db, deps.storage, tenantId, slug);

  // 4. The draft's media: signed URLs of the originals (not archived, valid paths only).
  const usable = read.assets.filter((a) => !a.archived && validOriginal(tenantId, a));
  // Never longer than the token has left (security review B3), in whole seconds, rounded down:
  // claims.exp > now, so at least 1 s.
  const ttl = Math.max(1, Math.min(deps.mediaTtlSeconds ?? PREVIEW_MEDIA_TTL_SECONDS, Math.floor(claims.exp - now)));
  const sign = deps.signMedia ?? signWith(db);
  const signed = usable.length === 0 ? new Map<string, string>() : await sign(usable.map((a) => a.original_path), ttl);
  const contextAssets: ContextAsset[] = usable
    .filter((a) => signed.has(a.original_path))
    .map(({ original_path, archived: _archived, ...a }) => ({ ...a, public_path: original_path }));

  // 5. The draft as a release would hold it, its gaps marked, or refused.
  const judged = judgeDraft(slug, read, bundle, {
    assets: contextAssets,
    mediaUrl: (path) => signed.get(path) ?? '',
    localMediaOrigin: deps.stackUrl === undefined ? null : localStackOrigin(deps.stackUrl),
  });
  if (!judged.ok) return fail('draft_invalid', judged.details);

  const generatedAt = new Date(now * 1000).toISOString();
  const record = {
    id: read.entry.id,
    // A draft has no revision; this names the draft version the preview shows.
    revisionId: `draft:${read.draft.version}`,
    slug: judged.slug,
    title: judged.title,
    sortAt: judged.sortAt,
    // As if published now: the entry keeps its first publication, if it has one.
    firstPublishedAt: read.entry.first_published_at === null ? generatedAt : new Date(read.entry.first_published_at).toISOString(),
    lastPublishedAt: generatedAt,
    schemaVersion: judged.type.version,
    data: judged.data,
  };
  const { id, revisionId, ...rest } = record;
  const overlaid: BundleEntry = { id, revisionId, contentHash: entryContentHash(record), ...rest };

  // 6. The overlay: the draft replaces its published record in place, or is added to its type.
  const entries: Record<string, BundleEntry[]> = {};
  // A mark in what is published was pasted out of a preview, and would be taken for the draft's.
  const published = JSON.parse(withoutPreviewMarks(JSON.stringify(bundle?.entries ?? {}))) as Bundle['entries'];
  for (const [t, list] of Object.entries(published)) entries[t] = [...list];
  entries[read.entry.type] = withPreviewed(entries[read.entry.type] ?? [], overlaid, isManuallyOrdered(judged.type));

  // Which texts of the page are the draft's, for the bar that says when there are none (SDK 0.5.2). An editor's are
  // marked by the site, from `fields`.
  const places = textPlaces(judged.type, judged.data);
  if (link !== null) markPreviewTexts(entries, overlaid.id, places);

  // What the bar calls the entry. A title that is missing is a mark in the page, and no name; that of the only entry
  // of its type is one of its values, an address say. The CMS calls that one as its list does.
  const manifest = getModule(slug)!;
  const only = isSingleton(manifest, judged.type.name);
  const untitled = only || judged.gaps.some((gap) => gap.path === judged.type.preview.title);
  const name = (untitled ? null : judged.title?.trim()) || (only && structureLabel(manifest.structure, judged.type.name)) || judged.type.label;

  return {
    ok: true,
    bundle: {
      format: 1,
      tenant: slug,
      release: bundle?.release ?? 0,
      generatedAt,
      entries,
      preview: {
        entryId: overlaid.id,
        draftVersion: read.draft.version,
        expiresAt: claims.exp,
        name,
        // SDK 0.5.0; an older one reads none of these. By the entry's id: that address always leads to it.
        // The reader of a shared link gets neither the address in the CMS nor the fields, but for the gaps.
        ...(link === null && deps.cmsOrigin ? { entryUrl: new URL(entryHref(slug, judged.type.name, { id: overlaid.id }), deps.cmsOrigin).href } : {}),
        gaps: judged.gaps,
        ...(link === null ? { fields: places } : {}),
      },
    },
  };
}

/** The original's stored path is the one its tenant, id and filename give (as the release build checks). */
function validOriginal(tenantId: string, a: DraftAsset): boolean {
  try {
    return a.original_path === privateMediaPath(tenantId, a.id, a.filename);
  } catch {
    return false;
  }
}

/** Signed URLs through the admin client's Storage API (service_role reads media-private). */
const signWith =
  (db: SupabaseClient) =>
  async (paths: string[], expiresIn: number): Promise<Map<string, string>> => {
    const out = new Map<string, string>();
    const bucket = db.storage.from(MEDIA_PRIVATE);
    // What a browser could run is to be saved (decision 122.7): the site's `<img>` shows it, and the address opens nothing.
    const saved = await toBeSaved(bucket, paths);
    for (const [some, options] of [[paths.filter((path) => !saved.has(path)), undefined], [[...saved], { download: true }]] as const) {
      if (some.length === 0) continue;
      const { data, error } = await bucket.createSignedUrls([...some], expiresIn, options);
      if (error) throw error;
      for (const s of data ?? []) if (!s.error && s.path && s.signedUrl) out.set(s.path, s.signedUrl);
    }
    return out;
  };

// ---------------------------------------------------------------------------------------------
// HTTP

const STATUS: Record<PreviewFailure, number> = { invalid_token: 401, not_found: 404, draft_invalid: 422 };

/** Never cached (§7.5): the response holds a draft and is scoped by a short-lived token. */
const NO_STORE = { 'cache-control': 'private, no-store' };

const json = (status: number, value: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...NO_STORE, ...extra } });

const BEARER = /^Bearer ([A-Za-z0-9_.-]+)$/;

/**
 * GET /api/preview/{tenant} with `Authorization: Bearer <token>`. 200 with the {@link PreviewBundle};
 * 401 `invalid_token` for a missing, malformed, tampered or expired token, a token of another
 * tenant, or a tenant that cannot preview (one answer for all, so the endpoint tells nothing about
 * which tenants exist); 404 when the entry is gone or archived; 422
 * `draft_invalid` with the issue codes and paths; 500 otherwise. Every response is
 * `cache-control: private, no-store`. The token is never read from the URL, which servers and
 * proxies log.
 */
export async function handlePreviewRequest(req: Request, tenant: string, deps: () => Promise<PreviewDeps>): Promise<Response> {
  const token = BEARER.exec(req.headers.get('authorization') ?? '')?.[1];
  if (token === undefined) return json(401, { error: 'invalid_token' }, { 'www-authenticate': 'Bearer' });
  try {
    const result = await readPreview(await deps(), { tenant, token });
    if (!result.ok) {
      const extra: Record<string, string> = result.failure === 'invalid_token' ? { 'www-authenticate': 'Bearer' } : {};
      return json(STATUS[result.failure], { error: result.failure, ...(result.details ? { details: result.details } : {}) }, extra);
    }
    return json(200, result.bundle);
  } catch (error) {
    // Codes only, never a secret or the token.
    console.error('[cms-preview] preview failed', error instanceof Error ? error.message : 'unknown error');
    return json(500, { error: 'error' });
  }
}
