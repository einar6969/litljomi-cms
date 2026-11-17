/**
 * The CMS's own address (`CMS_PUBLIC_URL`, as lib/worker-trigger.ts reads it), for the absolute URLs
 * in a page's metadata. Null when it is unset or not an http(s) URL: Next.js then falls back to its
 * own default (the deployment's address on Vercel, localhost elsewhere).
 */
export function publicOrigin(): URL | null {
  const value = process.env.CMS_PUBLIC_URL;
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? new URL(url.origin) : null;
  } catch {
    return null;
  }
}
