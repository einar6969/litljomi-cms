import 'server-only';
import { z } from 'zod';
import { canonicalUuid } from '@litljomi/rich-text';
import type { ReleaseView } from '@litljomi/cms-schema';
import { PREVIEW_PATH_PARAM, PREVIEW_TOKEN_TTL_SECONDS, isUsablePreviewSecret, safePreviewPath, signPreviewToken } from '@litljomi/cms-sdk';
import { getModule } from '@/modules/registry';
// Not '@/lib/tenant': that module loads the editor's cookie-bound client (next/headers).
import { isActive } from '@/lib/tenant-status';
import type { SupabaseClient } from '@/lib/supabase/types';
import { validate } from '../worker/validate';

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
 * site's preview URL with the token and the entry's path on the site (M3-12).
 */

export type MintDeps = {
  /** The editor's client: the publishable key and the editor's session. */
  editor: SupabaseClient;
  /** The secret-key client (`createAdminClient`). */
  admin: SupabaseClient;
  /** The current time in Unix seconds. */
  nowSeconds: () => number;
};

export type MintInput = { entryId: string; siteId?: string };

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
   * The draft does not satisfy its type's publishing requirements (the publish validator's), so the
   * preview endpoint would refuse it. `fields` are the keys of the top-level fields at fault, once
   * each; empty when the draft cannot be upcast or the cause is not a field.
   */
  | 'draft_invalid';

export type MintResult =
  | { ok: true; token: string; expiresAt: number; url: string }
  | { ok: false; failure: MintFailure; fields?: string[] };

type PreviewSite = { id: string; preview_url: string; preview_secret: string };
type EntryRow = { id: string; tenant_id: string; type: string; slug: string | null; sort_at: string | null; draft_version: number };

/**
 * Where the site's preview route sends the editor (spec §7.5): the entry's own path from the
 * module's `site.path` (§3.2); for a type with no page of its own (A7), the first page its checks
 * show it on, given a release that holds it; the site's home page when the type has no site
 * integration or the entry has no path yet (an event without a slug). The site checks the path again.
 */
function entryPath(tenant: string, e: EntryRow): string {
  const site = getModule(tenant)?.site;
  const integration = site && Object.hasOwn(site, e.type) ? site[e.type] : undefined;
  if (!integration) return '/';
  const entry = { id: e.id, type: e.type, slug: e.slug, sortAt: e.sort_at };
  try {
    if (integration.path) return safePreviewPath(integration.path(entry)) ?? '/';
    const shown: ReleaseView = { entries: (type) => (type === e.type ? [entry] : []) };
    const first = integration.checks(entry, shown, null).find((c) => c.expect === 'present');
    return (first && safePreviewPath(first.path)) ?? '/';
  } catch {
    return '/';
  }
}

const fail = (failure: MintFailure): MintResult => ({ ok: false, failure });

type DraftRead = { draft: { data: unknown; version: number; schema_version: number } } | null;

/**
 * The top-level fields the draft fails on, by the publish validator the worker uses (so the two
 * agree), after the same in-memory upcast the preview endpoint does; null when it passes, or when
 * the tenant's module does not know the type (the endpoint then answers for itself). The first
 * path segment of each issue, once each, in order: the same naming the publish refusal uses.
 */
function invalidFields(tenant: string, type: string, read: NonNullable<DraftRead>): string[] | null {
  const contentType = getModule(tenant)?.types.find((t) => t.name === type);
  if (!contentType) return null;
  let data: unknown;
  try {
    data = contentType.upcast(read.draft.data, read.draft.schema_version);
  } catch {
    return [];
  }
  const failure = validate(contentType, data);
  if (failure === null) return null;
  const keys: string[] = [];
  const issues = Array.isArray(failure.issues) ? (failure.issues as Array<{ path?: unknown[] }>) : [];
  for (const issue of issues) {
    const first = Array.isArray(issue.path) ? issue.path[0] : undefined;
    if (typeof first === 'string' && first !== '') keys.push(first);
  }
  return [...new Set(keys)];
}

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
  const entry = await api.from('entry_list').select('id, tenant_id, type, slug, sort_at, draft_version').eq('id', input.entryId).maybeSingle();
  if (entry.error) {
    if (entry.status === 401) return fail('auth');
    throw new Error(`entry_list: ${entry.error.code}`);
  }
  if (!entry.data) return fail('not_found');
  const row = entry.data as EntryRow;
  const { tenant_id: tenantId, draft_version: draftVersion } = row;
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

  // Option A: a draft the preview endpoint would refuse (the publish validator) is refused here,
  // with the fields at fault. Read with the secret key, after the editor's RLS read above has
  // decided the editor may see this entry; the answer is the editor's own draft's field keys.
  const draft = await deps.admin.schema('api').rpc('worker_preview_draft', { p_tenant_id: tenantId, p_entry_id: input.entryId });
  if (draft.error) throw new Error(`worker_preview_draft: ${draft.error.code}`);
  const read = draft.data as DraftRead;
  if (!read) return fail('not_found');
  const fields = invalidFields(slug, row.type, read);
  if (fields !== null) return { ok: false, failure: 'draft_invalid', fields };

  const exp = Math.floor(deps.nowSeconds()) + PREVIEW_TOKEN_TTL_SECONDS;
  const token = signPreviewToken({ tenant: slug, entry_id: input.entryId, draft_version: draftVersion, exp }, site.preview_secret);
  url.searchParams.set('token', token);
  url.searchParams.set(PREVIEW_PATH_PARAM, entryPath(slug, row));
  return { ok: true, token, expiresAt: exp, url: url.toString() };
}

// ---------------------------------------------------------------------------------------------
// HTTP

const body = z.strictObject({ entryId: canonicalUuid, siteId: canonicalUuid.optional() });

const STATUS: Record<MintFailure, number> = { auth: 401, not_found: 404, preview_unavailable: 409, site_required: 409, draft_invalid: 422 };

/** Never cached (§7.5): the token is the editor's and short-lived. */
const NO_STORE = { 'cache-control': 'private, no-store' };

const json = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...NO_STORE } });

/**
 * POST /api/preview-token with `{ entryId, siteId? }` as JSON. 200 `{ token, expiresAt, url }`;
 * 400 for another body; 401 without a valid session; 403 for a cross-origin request; 404 when the
 * editor cannot read the entry or names a site that is not one of its tenant's preview sites; 409
 * when the tenant has no preview site, or several and none named; 422 `draft_invalid` when the
 * draft fails the type's publishing requirements. The body of a failure is `{ error: <code> }`,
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
    if (!result.ok) return json(STATUS[result.failure], result.fields ? { error: result.failure, fields: result.fields } : { error: result.failure });
    return json(200, { token: result.token, expiresAt: result.expiresAt, url: result.url });
  } catch (error) {
    // The error carries codes only, never a secret or the token.
    console.error('[cms-preview] preview token failed', error instanceof Error ? error.message : 'unknown error');
    return json(500, { error: 'error' });
  }
}
