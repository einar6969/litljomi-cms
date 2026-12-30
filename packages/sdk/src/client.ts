import type { Bundle, BundleEntry, Pointer } from './bundle.ts';
import { withFieldMarks } from './marks.ts';
import { readUnverifiedPreviewClaims } from './preview-token.ts';
import { CmsPreviewError } from './preview.ts';

export interface CmsClient {
  getBundle(): Promise<Bundle>;
  getEntries<T = Record<string, unknown>>(type: string): Promise<BundleEntry<T>[]>;
  getEntry<T = Record<string, unknown>>(type: string, slug: string): Promise<BundleEntry<T> | null>;
}

const BUNDLE_PATH = /^releases\/\d+\.json$/;
const ERROR_CODE = /^[a-z_]{1,40}$/;

/**
 * How long one content read waits for its response, body included, before it gives up: the
 * pointer, the bundle, and in draft mode the preview endpoint, each with a timer of its own (spec
 * §7.3). A read that storage never answers would otherwise hold the visitor's request until the
 * host's function limit (300 s on Vercel, plan A8). `createCmsClient`'s `readTimeoutMs` overrides it.
 */
export const CMS_READ_TIMEOUT_MS = 10_000;

/** The public object path of Supabase Storage, and the uncached origin route beside it (§7.3, 0.3.0). */
const PUBLIC_OBJECT_PATH = '/storage/v1/object/public/';
const ORIGIN_INFO_PATH = '/storage/v1/object/info/public/';

/**
 * The highest release each client base and tenant has read from the origin route in this server
 * instance: a CDN pointer read in the legacy state (no metadata) is never accepted below it
 * (docs/plans/2026-12-03-publish-latency.md §4.3, rule 4). Per instance only; the live check is the
 * proof across instances.
 */
const highestOriginRelease = new Map<string, number>();

/** The longest delay a timer holds (2^31 - 1 ms); a longer one fires at once. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * A content read did not finish within its timeout (CMS_READ_TIMEOUT_MS or `readTimeoutMs`). The
 * render that asked for it fails, as on any other read error, so Next.js keeps the page it had.
 */
export class CmsTimeoutError extends Error {
  constructor(
    readonly url: string,
    readonly timeoutMs: number,
  ) {
    super(`cms: ${url} did not answer within ${timeoutMs} ms`);
    this.name = 'CmsTimeoutError';
  }
}

export type CmsPreviewOptions = {
  /** The CMS's origin (`CMS_PREVIEW_BASE_URL`, such as https://cms.litljomi.is). */
  cmsBaseUrl: string;
  /** The preview token for this request, or null outside draft mode: `readPreviewToken`. */
  token: () => Promise<string | null> | string | null;
  /**
   * Called when the preview can't be shown (CmsPreviewError `refused`): the site's own
   * `redirect(PREVIEW_ENDED_PATH)`, which throws, so the page is not rendered.
   */
  ended: () => never;
};

/**
 * Reads the current release with the Next.js fetch cache (tag `cms`, revalidate 3600) and the
 * immutable bundle it names with `force-cache`. Never `no-store`: that would make the site's routes
 * dynamic (spec §7.3). `next` is a Next.js fetch extension; other runtimes ignore it.
 *
 * Since 0.3.0 (docs/plans/2026-12-03-publish-latency.md §4.3), when `deliveryBaseUrl` is a Supabase
 * Storage public URL (`…/storage/v1/object/public/<bucket>`), the current release is read from the
 * pointer's object row on Storage's uncached origin route (`…/storage/v1/object/info/public/…`),
 * whose user metadata the CMS writes with the pointer, so a site regenerating right after a publish
 * never reads an old pointer from the CDN:
 *
 * 1. The origin read fails (network, timeout, a status other than 200, not JSON): the read throws and
 *    the render fails, so Next.js keeps the last good page. There is no fallback to the CDN pointer.
 * 2. Its metadata is a valid pointer of this tenant: that release is read.
 * 3. Its metadata is present but not such a pointer: the read throws.
 * 4. It has no metadata (`{}`: the pointer was written by a CMS that does not write it): the CDN
 *    pointer `current.json` is read as before 0.3.0.
 *
 * An origin answer that is not the pointer's own object row (no `metadata` field, another name) is a
 * failed read. On either path, a release lower than one this server instance has read from the
 * origin is refused (the render fails).
 *
 * With any other base URL the CDN pointer is read as before.
 *
 * With `preview`, a request whose `token()` gives a token (draft mode, spec §7.5) reads the CMS
 * preview endpoint instead: `GET {cmsBaseUrl}/api/preview/{tenant}` with the token as a Bearer
 * header, `no-store` (draft mode renders per request anyway). When the preview has expired or the
 * endpoint refuses it, `ended()` sends the browser to the page that says so (0.4.0); a failure that
 * may pass (a 5xx, a timeout) throws, as any failed read does, and leaves the preview as it was.
 * Outside draft mode the published release is read as above. The previewed entry's texts carry invisible
 * marks (0.5.0, `marks.ts`); a release's never do.
 *
 * Every read gives up after `readTimeoutMs` (default CMS_READ_TIMEOUT_MS), from the request to the
 * end of its body, and rejects with CmsTimeoutError; it never answers with partial, empty or default
 * content. The timer races the fetch and also aborts it: the abort frees the connection, and the
 * race holds where the abort cannot reach (Next.js drops `signal` on the fetch it makes to refresh a
 * stale cache entry). A failed read leaves Next.js's fetch cache as it was: Next.js stores a
 * response only once its whole body has arrived with status 200, and an aborted body is not stored.
 */
export function createCmsClient(o: {
  deliveryBaseUrl: string;
  tenant: string;
  fetch?: typeof fetch;
  preview?: CmsPreviewOptions;
  /** Milliseconds each read may take, body included (default CMS_READ_TIMEOUT_MS). */
  readTimeoutMs?: number;
}): CmsClient {
  const doFetch = o.fetch ?? fetch;
  const base = o.deliveryBaseUrl.replace(/\/+$/, '');
  const timeoutMs = o.readTimeoutMs ?? CMS_READ_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMER_MS) {
    throw new Error('cms: readTimeoutMs must be a whole number of milliseconds from 1 to 2147483647');
  }

  /**
   * Runs `read` (the fetch and the reading of its body) with an abort signal, and rejects with
   * CmsTimeoutError once `timeoutMs` has passed, whether or not the fetch honours the signal. The
   * timer is cleared as soon as the read settles.
   */
  async function timed<T>(url: string, read: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new CmsTimeoutError(url, timeoutMs);
        reject(error); // first, so the race settles with the timeout rather than the abort's error
        controller.abort(error);
      }, timeoutMs);
    });
    const work = read(controller.signal);
    // After a timeout the abandoned read may still reject (with the abort); that is not a failure.
    work.catch(() => {});
    try {
      return await Promise.race([work, expired]);
    } finally {
      clearTimeout(timer);
    }
  }

  // Untyped on purpose: the caller checks `format`, tenant and release before trusting the shape.
  function readJson(url: string, init: object): Promise<unknown> {
    return timed(url, async (signal) => {
      const res = await doFetch(url, { ...init, signal });
      if (!res.ok) {
        // Not read: free the connection. Next.js caches only a 200, so nothing of this is stored.
        res.body?.cancel().catch(() => {});
        throw new Error(`cms: ${url} responded ${res.status}`);
      }
      return res.json();
    });
  }

  async function getPreviewBundle(preview: CmsPreviewOptions, token: string): Promise<Bundle> {
    // Read on use: a site without preview configured fails only the draft-mode request.
    const previewBase = preview.cmsBaseUrl.replace(/\/+$/, '');
    const url = `${previewBase}/api/preview/${encodeURIComponent(o.tenant)}`;
    // The same timeout as the delivery reads, the refusal's body included.
    const bundle = await timed(url, async (signal) => {
      const res = await doFetch(url, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal });
      if (!res.ok) {
        let code = 'error';
        try {
          const body = (await res.json()) as { error?: unknown };
          if (typeof body?.error === 'string' && ERROR_CODE.test(body.error)) code = body.error;
        } catch {
          // Not JSON: the status says enough.
        }
        throw new CmsPreviewError(res.status, code);
      }
      return (await res.json()) as Bundle;
    });
    if (bundle?.format !== 1) throw new Error(`cms: unsupported preview format ${String(bundle?.format)}`);
    if (bundle.tenant !== o.tenant) throw new Error('cms: preview tenant does not match');
    if (!Number.isSafeInteger(bundle.release) || bundle.release < 0) throw new Error('cms: preview release is not a release number');
    if (typeof bundle.entries !== 'object' || bundle.entries === null) throw new Error('cms: preview has no entries');
    // The endpoint has accepted the token; this only reads what it names (`CmsPreview`).
    const openedFor = readUnverifiedPreviewClaims({ token, nowSeconds: Math.floor(Date.now() / 1000) })?.entry_id;
    if (bundle.preview && openedFor !== undefined) bundle.preview.openedFor = openedFor;
    return withFieldMarks(bundle);
  }

  /** The pointer, checked: this tenant's, a release number, and exactly that release's bundle. */
  function checkedPointer(value: unknown): Pointer {
    const pointer = value as Pointer;
    if (pointer?.format !== 1) throw new Error(`cms: unsupported pointer format ${String(pointer?.format)}`);
    if (pointer.tenant !== o.tenant) throw new Error('cms: pointer tenant does not match');
    if (!Number.isSafeInteger(pointer.release) || pointer.release < 1) throw new Error('cms: pointer release is not a release number');
    if (typeof pointer.bundle !== 'string' || !BUNDLE_PATH.test(pointer.bundle)) throw new Error('cms: unexpected bundle path in pointer');
    // The pointer names exactly its own release's bundle (Task 26 security r1, F4).
    if (pointer.bundle !== `releases/${pointer.release}.json`) throw new Error('cms: pointer bundle is not its release\'s bundle');
    return pointer;
  }

  const pointerInit = { next: { tags: ['cms'], revalidate: 3600 } };
  const cdnPointerUrl = `${base}/${o.tenant}/current.json`;
  // Only the first occurrence: the bucket and tenant follow it.
  const originUrl = base.includes(PUBLIC_OBJECT_PATH) ? `${base.replace(PUBLIC_OBJECT_PATH, ORIGIN_INFO_PATH)}/${o.tenant}/current.json` : null;
  const guardKey = `${base} ${o.tenant}`;

  /** The current pointer by the rules above (0.3.0). */
  async function readPointer(): Promise<Pointer> {
    if (originUrl === null) return checkedPointer(await readJson(cdnPointerUrl, pointerInit));
    const row: unknown = await readJson(originUrl, pointerInit);
    // Only the pointer's own object row counts; anything else is a failed read (rule 1), never "no
    // metadata" (rule 4).
    if (row === null || typeof row !== 'object' || Array.isArray(row) || !Object.hasOwn(row, 'metadata') || (row as { name?: unknown }).name !== `${o.tenant}/current.json`) {
      throw new Error('cms: unexpected origin answer');
    }
    const metadata = (row as { metadata: unknown }).metadata;
    const absent = metadata === null || (typeof metadata === 'object' && !Array.isArray(metadata) && Object.keys(metadata).length === 0);
    const pointer = checkedPointer(absent ? await readJson(cdnPointerUrl, pointerInit) : metadata);
    // Never below a release this instance has read from the origin, on either path (the pointer only
    // moves forward, so only a cache race could offer an older one): the render fails instead.
    const seen = highestOriginRelease.get(guardKey);
    if (seen !== undefined && pointer.release < seen) {
      throw new Error(`cms: the ${absent ? 'CDN pointer' : 'origin'} names release ${pointer.release}, older than release ${seen} read from the origin`);
    }
    if (!absent) highestOriginRelease.set(guardKey, Math.max(seen ?? 0, pointer.release));
    return pointer;
  }

  async function getBundle(): Promise<Bundle> {
    if (o.preview) {
      try {
        const token = await o.preview.token();
        if (token) return await getPreviewBundle(o.preview, token);
      } catch (error) {
        if (error instanceof CmsPreviewError && error.refused) o.preview.ended();
        throw error;
      }
    }
    const pointer = await readPointer();
    const bundle = (await readJson(`${base}/${o.tenant}/${pointer.bundle}`, { cache: 'force-cache' })) as Bundle;
    if (bundle?.format !== 1) throw new Error(`cms: unsupported bundle format ${String(bundle?.format)}`);
    if (bundle.tenant !== o.tenant) throw new Error('cms: bundle tenant does not match');
    if (bundle.release !== pointer.release) throw new Error('cms: bundle release does not match the pointer');
    // Only the preview endpoint's answer has one: by it a page shows itself as a preview.
    delete bundle.preview;
    return bundle;
  }

  async function getEntries<T>(type: string): Promise<BundleEntry<T>[]> {
    const { entries } = await getBundle();
    return (Object.hasOwn(entries, type) ? (entries[type] ?? []) : []) as BundleEntry<T>[];
  }

  return {
    getBundle,
    getEntries,
    async getEntry<T>(type: string, slug: string) {
      return (await getEntries<T>(type)).find((e) => e.slug === slug) ?? null;
    },
  };
}
