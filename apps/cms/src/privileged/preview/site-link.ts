import 'server-only';
import { PREVIEW_PATH_PARAM, PREVIEW_TOKEN_TTL_SECONDS, isUsablePreviewSecret, signPreviewToken } from '@litljomi/cms-sdk';
import type { SupabaseClient } from '@/lib/supabase/types';

/**
 * The way onto a site's preview (architecture §7.5): its preview address with a token signed with its
 * secret. Whether a token may be made is decided before this: for an editor in `token.ts`, for the reader
 * of a shared link in `shared.ts`. The secret leaves the two only as a signature.
 */

type SiteRow = { id: string; preview_url: string; preview_secret: string };

export type PreviewSite = { ok: true; url: URL; secret: string };

/** `not_found`: the site that was named is not one of the tenant's preview sites. */
export type NoPreviewSite = { ok: false; failure: 'not_found' | 'preview_unavailable' | 'site_required' };

const none = (failure: NoPreviewSite['failure']): NoPreviewSite => ({ ok: false, failure });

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

/** The tenant's site that can preview, or the one named. Read with the secret key: the caller has decided the access. */
export async function previewSite(admin: SupabaseClient, tenantId: string, siteId?: string): Promise<PreviewSite | NoPreviewSite> {
  const sites = await admin.schema('api').rpc('worker_preview_sites', { p_tenant_id: tenantId });
  if (sites.error) throw new Error(`worker_preview_sites: ${sites.error.code}`);
  const all = (sites.data ?? []) as SiteRow[];
  let site: SiteRow | undefined;
  if (siteId !== undefined) {
    site = all.find((s) => s.id === siteId);
    if (!site) return none('not_found');
  } else {
    if (all.length > 1) return none('site_required');
    site = all[0];
  }
  if (!site) return none('preview_unavailable');
  // A secret shorter than 32 characters signs nothing (security review B5).
  if (!isUsablePreviewSecret(site.preview_secret)) return none('preview_unavailable');
  let url: URL;
  try {
    url = new URL(site.preview_url);
  } catch {
    return none('preview_unavailable');
  }
  if (!isAllowedPreviewUrl(url)) return none('preview_unavailable');
  return { ok: true, url, secret: site.preview_secret };
}

/** A token of ten minutes, and the site's address that opens with it at `path`. */
export function siteLink(site: PreviewSite, claims: { tenant: string; entry_id: string; draft_version: number }, path: string, nowSeconds: number): { token: string; expiresAt: number; url: string } {
  const exp = Math.floor(nowSeconds) + PREVIEW_TOKEN_TTL_SECONDS;
  const token = signPreviewToken({ ...claims, exp }, site.secret);
  const url = new URL(site.url);
  url.searchParams.set('token', token);
  url.searchParams.set(PREVIEW_PATH_PARAM, path);
  return { token, expiresAt: exp, url: url.toString() };
}
