import 'server-only';
import { z } from 'zod';
import { canonicalUuid } from '@litljomi/rich-text';
import { PREVIEW_PATH_PARAM, PREVIEW_TOKEN_TTL_SECONDS, isUsablePreviewSecret, signPreviewToken } from '@litljomi/cms-sdk';
import { getModule } from '@/modules/registry';
import { previewPages } from '@/lib/preview-pages';
// Not '@/lib/tenant': that module loads the editor's cookie-bound client (next/headers).
import { isActive } from '@/lib/tenant-status';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { ReleaseStorage } from '../worker/build-release';
import { deliveredBundle, judgeDraft, readDraft } from './draft';

/**
 * The preview token route's logic (spec §7.5, plan M3-10). The editor's session is verified with
 * Supabase Auth, and the entry is read with the editor's own JWT, so whether the editor may read it
 * is the database's decision (RLS). Only then is the site's preview secret read, with the secret
 * key through the service_role-only `api.worker_preview_sites`, and the token minted: HMAC over
 * `{tenant, entry_id, draft_version, exp}`, valid 10 minutes. It covers the entry's draft as it is
 * saved while the token is valid, not only that version (decision 96). Token minting is the
 * authorization check for preview (§7.5): the preview endpoint trusts what a valid token names.
 *
 * The secret never leaves this module; the response carries only the token, its expiry and the
 * site's preview URL with the token and a page of the entry's on the site (M3-12): the first the
 * module declares, or the one asked for, which must be one of them (decision 117.8, `previewPages`).
 *
 * No token is made for a draft the preview endpoint would refuse: both judge it by `judgeDraft`, against
 * the same release. That comes last, after the editor's access has been decided.
 */

export type MintDeps = {
  /** The editor's client: the publishable key and the editor's session. */
  editor: SupabaseClient;
  /** The secret-key client (`createAdminClient`). */
  admin: SupabaseClient;
  /** The current time in Unix seconds. */
  nowSeconds: () => number;
  /** Reads the delivered bundle; defaults to the secret-key client's Storage API. */
  storage?: Pick<ReleaseStorage, 'download'>;
};

/** `path`: the page to open, one the module declares for the entry; without it, the first of them. */
export type MintInput = { entryId: string; siteId?: string; path?: string };

export type MintFailure =
  /** No signed-in editor, or Auth refused the session (expired, revoked, malformed). */
  | 'auth'
  /** The entry is not readable by the editor (another tenant's, or no such entry), or its tenant is not active. */
  | 'not_found'
  /** The tenant has no site that can preview (a preview URL and a preview secret). */
  | 'preview_unavailable'
  /** The tenant has more than one site that can preview and none was named. */
  | 'site_required'
  /**
   * The draft cannot be previewed: something is missing that no mark can stand for (a date, a link), or
   * a value publishing refuses. `fields` are the keys of the top-level fields at fault, once each; empty
   * when the draft cannot be upcast or the cause is not a field.
   */
  | 'draft_invalid'
  /**
   * The page asked for is not one the module declares for the entry in this preview. `pages` are those it
   * may ask for beside the first, so that an editor's page that offered another can put its offer right.
   */
  | 'path_unknown';

export type MintResult =
  | { ok: true; token: string; expiresAt: number; url: string }
  | { ok: false; failure: MintFailure; fields?: string[]; pages?: string[] };

type PreviewSite = { id: string; preview_url: string; preview_secret: string };
type EntryRow = { tenant_id: string; draft_version: number };

const fail = (failure: MintFailure): MintResult => ({ ok: false, failure });

// IPv4 loopback (127.0.0.0/8) as the URL parser normalises it, `localhost` and IPv6 `[::1]`.
const LOOPBACK_IPV4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const isLoopback = (hostname: string): boolean => hostname === 'localhost' || hostname === '[::1]' || LOOPBACK_IPV4.test(hostname);

/**
 * The token travels in the preview URL's query, so the URL is https, or plain http only to a
 * loopback host (local development and the local test stack). Anything else cannot preview
 * (security review B4).
 */
const isAllowedPreviewUrl = (url: URL): boolean =>
  url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url.hostname));

export async function mintPreviewToken(deps: MintDeps, input: MintInput): Promise<MintResult> {
  let user: unknown;
  try {
    const { data, error } = await deps.editor.auth.getUser();
    user = error ? null : data.user;
  } catch {
    user = null;
  }
  if (!user) return fail('auth');

  // Read with the editor's JWT: RLS hides another tenant's entry and a non-member's tenant.
  const api = deps.editor.schema('api');
  const entry = await api.from('entry_list').select('tenant_id, draft_version').eq('id', input.entryId).maybeSingle();
  if (entry.error) {
    if (entry.status === 401) return fail('auth');
    throw new Error(`entry_list: ${entry.error.code}`);
  }
  if (!entry.data) return fail('not_found');
  const { tenant_id: tenantId, draft_version: draftVersion } = entry.data as EntryRow;
  const tenant = await api.from('my_tenants').select('id, slug, status').eq('id', tenantId).maybeSingle();
  if (tenant.error) {
    if (tenant.status === 401) return fail('auth');
    throw new Error(`my_tenants: ${tenant.error.code}`);
  }
  if (!tenant.data || !isActive(tenant.data)) return fail('not_found');
  const slug = (tenant.data as { slug: string }).slug;

  // Only now the secret, for the entry's own tenant.
  const sites = await deps.admin.schema('api').rpc('worker_preview_sites', { p_tenant_id: tenantId });
  if (sites.error) throw new Error(`worker_preview_sites: ${sites.error.code}`);
  const all = (sites.data ?? []) as PreviewSite[];
  let site: PreviewSite | undefined;
  if (input.siteId !== undefined) {
    site = all.find((s) => s.id === input.siteId);
    if (!site) return fail('not_found');
  } else {
    if (all.length === 0) return fail('preview_unavailable');
    if (all.length > 1) return fail('site_required');
    site = all[0];
  }
  if (!site) return fail('preview_unavailable');
  // A secret shorter than 32 characters signs nothing (security review B5).
  if (!isUsablePreviewSecret(site.preview_secret)) return fail('preview_unavailable');

  let url: URL;
  try {
    url = new URL(site.preview_url);
  } catch {
    return fail('preview_unavailable');
  }
  if (!isAllowedPreviewUrl(url)) return fail('preview_unavailable');

  // A draft the preview endpoint would refuse is refused here, with the fields at fault. Read with the
  // secret key, after the editor's RLS read above has decided the editor may see this entry; the
  // answer is the editor's own draft's field keys.
  const read = await readDraft(deps.admin, tenantId, input.entryId);
  if (!read || read.entry.archived) return fail('not_found');
  const bundle = await deliveredBundle(deps.admin, deps.storage, tenantId, slug);
  const judged = judgeDraft(slug, read, bundle);
  if (!judged.ok) return { ok: false, failure: 'draft_invalid', fields: judged.fields };

  // As the entry stands in the preview, which is this release with the draft in it.
  // The site's home page for a type the site shows nowhere. The site checks the path again.
  const pages = previewPages(getModule(slug)!, { id: read.entry.id, type: read.entry.type, slug: judged.slug, sortAt: judged.sortAt }, bundle);
  if (input.path !== undefined && !pages.includes(input.path)) return { ok: false, failure: 'path_unknown', pages: pages.slice(1) };
  const path = input.path ?? pages[0] ?? '/';

  const exp = Math.floor(deps.nowSeconds()) + PREVIEW_TOKEN_TTL_SECONDS;
  const token = signPreviewToken({ tenant: slug, entry_id: input.entryId, draft_version: draftVersion, exp }, site.preview_secret);
  url.searchParams.set('token', token);
  url.searchParams.set(PREVIEW_PATH_PARAM, path);
  return { ok: true, token, expiresAt: exp, url: url.toString() };
}

// ---------------------------------------------------------------------------------------------
// HTTP

const body = z.strictObject({ entryId: canonicalUuid, siteId: canonicalUuid.optional(), path: z.string().max(2048).optional() });

export const MINT_STATUS: Record<MintFailure, number> = { auth: 401, not_found: 404, preview_unavailable: 409, site_required: 409, draft_invalid: 422, path_unknown: 400 };

/** Never cached (§7.5): the token is the editor's and short-lived. */
const NO_STORE = { 'cache-control': 'private, no-store' };

const json = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...NO_STORE } });

/**
 * POST /api/preview-token with `{ entryId, siteId?, path? }` as JSON. 200 `{ token, expiresAt, url }`;
 * 400 for another body, and `path_unknown` for a page the entry is not on, with `pages`, the ones there
 * are beside the first; 401 without a valid session; 403 for a cross-origin request; 404 when the
 * editor cannot read the entry or names a site that is not one of its tenant's preview sites; 409
 * when the tenant has no preview site, or several and none named; 422 `draft_invalid` when the
 * draft cannot be previewed (`judgeDraft`). The body of a failure is `{ error: <code> }`,
 * with `fields` (the keys at fault) for 422.
 *
 * Cross-site requests: the session cookies are SameSite=Lax, so a cross-site POST carries none; a
 * request with an `Origin` other than the route's own is refused as well, and only a JSON body is
 * accepted (a form cannot send one without a CORS preflight).
 */
export async function handlePreviewTokenRequest(req: Request, deps: () => Promise<MintDeps>): Promise<Response> {
  const origin = req.headers.get('origin');
  if (origin !== null && origin !== new URL(req.url).origin) return json(403, { error: 'forbidden' });
  const contentType = req.headers.get('content-type') ?? '';
  if (!/^application\/json(\s*;|$)/i.test(contentType)) return json(400, { error: 'bad_request' });
  let input: unknown;
  try {
    input = await req.json();
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const parsed = body.safeParse(input);
  if (!parsed.success) return json(400, { error: 'bad_request' });
  try {
    const result = await mintPreviewToken(await deps(), parsed.data);
    if (!result.ok) return json(MINT_STATUS[result.failure], { error: result.failure, ...(result.fields && { fields: result.fields }), ...(result.pages && { pages: result.pages }) });
    return json(200, { token: result.token, expiresAt: result.expiresAt, url: result.url });
  } catch (error) {
    // The error carries codes, and the database's own message where a function answered with one: never a
    // secret, the token or a value of the draft.
    console.error('[cms-preview] preview token failed', error instanceof Error ? error.message : 'unknown error');
    return json(500, { error: 'error' });
  }
}
