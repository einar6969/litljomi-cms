// Worker step 3, before any notification: wait until the pointer's public URL serves the new
// release (decision 49.1; spec §7.2, §7.4). The Storage CDN was seen serving the old
// `{tenant}/current.json` for more than 33 s after it was overwritten, despite `max-age=30`
// (m1-report, sitting 5); a site notified while the CDN still serves the old pointer regenerates
// from it. So the worker polls the URL a site reads, without caching, until it shows release N (or
// a newer one), and only then notifies; when the bound runs out it notifies anyway and the live
// check reports the truth.
import { deliveryPointerPath } from './storage-paths';

/** Poll the public pointer about once a second. */
export const POINTER_POLL_MS = 1_000;
/**
 * Poll for at most this long after the pointer was written. The run's 300 s (the routes'
 * maxDuration, WORKER_MAX_DURATION_MS) add up as: up to 110 s for processing and the build before
 * the write + 120 s for this poll + 10 s for the notification and the records (FINISH_MARGIN_MS)
 * + 60 s for the live check. When the build takes longer, the run-deadline clamp in pointerWaitEnd
 * shortens the poll.
 */
export const POINTER_FRESH_MAX_MS = 120_000;
/** The notify/records allowance: kept free in the run besides the live check's window. */
export const FINISH_MARGIN_MS = 10_000;
/** One fetch of the pointer may take at most this long (and never past the bound). */
const POINTER_FETCH_TIMEOUT_MS = 5_000;
/**
 * A pointer body larger than this is "not fresh yet" and is not parsed (Task 29 security r1,
 * Minor 2). A pointer is a few small fields (about 100 bytes); 16 KiB leaves ample room.
 */
export const MAX_POINTER_BYTES = 16 * 1024;

/** The public URL of the tenant's pointer: `{supabaseUrl}/storage/v1/object/public/delivery/{slug}/current.json`. */
export function publicPointerUrl(supabaseUrl: string, tenantSlug: string): string {
  const base = supabaseUrl.replace(/\/+$/, '');
  return `${base}/storage/v1/object/public/delivery/${deliveryPointerPath(tenantSlug).split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * When the poll must end (epoch ms): the earlier of
 *
 * - `pointerWrittenAt + POINTER_FRESH_MAX_MS` (the cap), and
 * - `runDeadline - liveTimeoutMs - FINISH_MARGIN_MS`: the live check (its whole window) and the
 *   finish margin must still fit before the run's deadline. With a 300 s run and the 60 s live
 *   check, the poll ends at the latest 230 s into the run.
 *
 * Without a run deadline, the cap alone.
 */
export function pointerWaitEnd(pointerWrittenAt: number, runDeadline: number | undefined, liveTimeoutMs: number): number {
  const cap = pointerWrittenAt + POINTER_FRESH_MAX_MS;
  return runDeadline === undefined ? cap : Math.min(cap, runDeadline - liveTimeoutMs - FINISH_MARGIN_MS);
}

/** The test seams of the poll: the public fetch, the clock and the pause between polls. */
export type PointerSeams = {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  pollMs?: number;
};

export type PointerWaitInput = PointerSeams & {
  supabaseUrl: string;
  tenantSlug: string;
  /** The release the pointer must serve (or a newer one). */
  release: number;
  /** When the pointer was written (epoch ms). */
  pointerWrittenAt: number;
  /** When the run must be finished (epoch ms); see pointerWaitEnd. */
  runDeadline?: number;
  /** The live check's window that must still fit after the poll. */
  liveTimeoutMs: number;
};

export type PointerWaitResult = {
  /** The public URL served release N or newer. */
  fresh: boolean;
  /** From the write to the fresh answer, or to giving up. */
  lagMs: number;
  polls: number;
};

/**
 * Polls the pointer's public URL (no cache, no redirects, each fetch bounded) about every
 * POINTER_POLL_MS until its JSON's `release` is at least `release`, or until pointerWaitEnd; when
 * that end has already passed, it does not poll. A fetch error, a status other than 200, a body
 * over MAX_POINTER_BYTES or one that is not a pointer is "not fresh yet". Never throws.
 */
export async function waitForPublicPointer(o: PointerWaitInput): Promise<PointerWaitResult> {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? defaultSleep;
  const fetchFn = o.fetch ?? fetch;
  const pollMs = o.pollMs ?? POINTER_POLL_MS;
  const end = pointerWaitEnd(o.pointerWrittenAt, o.runDeadline, o.liveTimeoutMs);
  let url: string;
  try {
    url = publicPointerUrl(o.supabaseUrl, o.tenantSlug);
  } catch {
    return { fresh: false, lagMs: Math.max(0, now() - o.pointerWrittenAt), polls: 0 };
  }

  let polls = 0;
  for (;;) {
    const left = end - now();
    if (left <= 0) return { fresh: false, lagMs: Math.max(0, now() - o.pointerWrittenAt), polls };
    polls++;
    const fresh = await servesRelease(fetchFn, url, o.release, Math.min(POINTER_FETCH_TIMEOUT_MS, left));
    const at = now();
    if (fresh) return { fresh: true, lagMs: Math.max(0, at - o.pointerWrittenAt), polls };
    if (at < end) await sleep(Math.min(pollMs, end - at));
  }
}

/** Poll the origin route about every 250 ms, for at most ORIGIN_PROBE_MAX_MS. */
export const ORIGIN_POLL_MS = 250;
export const ORIGIN_PROBE_MAX_MS = 5_000;

/**
 * The origin route of the tenant's pointer: storage-api's anonymous `info/public` route, which
 * answers with the object's database row (version, etag, user metadata) and `cache-control:
 * private, no-cache`, so the Storage CDN passes it through (`cf-cache-status: DYNAMIC`, measured on
 * production 2026-12-03). It refuses a bucket that is not public.
 */
export function originPointerInfoUrl(supabaseUrl: string, tenantSlug: string): string {
  return publicPointerUrl(supabaseUrl, tenantSlug).replace('/storage/v1/object/public/', '/storage/v1/object/info/public/');
}

export type OriginProbeInput = PointerSeams & {
  supabaseUrl: string;
  tenantSlug: string;
  /** The MD5 (hex) of the pointer bytes written: the etag the origin's row reports once it is current. */
  etag: string;
  /** When the pointer was written (epoch ms). */
  pointerWrittenAt: number;
  maxMs?: number;
};

export type OriginProbeResult = {
  /** The origin's row reported the written pointer's etag. */
  fresh: boolean;
  /** From the write to the matching answer, or to giving up. */
  lagMs: number;
  polls: number;
  /** The last answer's `cf-cache-status` header (DYNAMIC expected), or null. */
  cache: string | null;
  /** The release the last readable answer's user metadata named (Phase 1a), or null. */
  metadataRelease: number | null;
};

/**
 * Phase 0 measurement (docs/plans/2026-12-03-publish-latency.md): how soon the origin route serves
 * the pointer just written, timed like waitForPublicPointer and run beside it. It gates nothing:
 * the delivery logs the result. Polls originPointerInfoUrl until its JSON `etag` (quotes removed)
 * equals `etag`, or until `maxMs` after it began. A fetch error, a status other than 200, an
 * oversized or malformed body is "not yet". Never throws.
 */
export async function probeOriginPointer(o: OriginProbeInput): Promise<OriginProbeResult> {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? defaultSleep;
  const fetchFn = o.fetch ?? fetch;
  const pollMs = o.pollMs ?? ORIGIN_POLL_MS;
  const end = now() + (o.maxMs ?? ORIGIN_PROBE_MAX_MS);
  const lag = () => Math.max(0, now() - o.pointerWrittenAt);
  let url: string;
  try {
    url = originPointerInfoUrl(o.supabaseUrl, o.tenantSlug);
  } catch {
    return { fresh: false, lagMs: lag(), polls: 0, cache: null, metadataRelease: null };
  }
  let polls = 0;
  let cache: string | null = null;
  let metadataRelease: number | null = null;
  for (;;) {
    const left = end - now();
    if (left <= 0) return { fresh: false, lagMs: lag(), polls, cache, metadataRelease };
    polls++;
    const answer = await originEtag(fetchFn, url, Math.min(POINTER_FETCH_TIMEOUT_MS, left));
    cache = answer.cache ?? cache;
    if (answer.etag !== null) metadataRelease = answer.metadataRelease;
    if (answer.etag === o.etag) return { fresh: true, lagMs: lag(), polls, cache, metadataRelease };
    const at = now();
    if (at < end) await sleep(Math.min(pollMs, end - at));
  }
}

type OriginAnswer = { etag: string | null; cache: string | null; metadataRelease: number | null };

/**
 * One origin read: the row's etag without quotes (null when unreadable), the cache status, and the
 * release its user metadata names (a safe integer, else null).
 */
async function originEtag(fetchFn: typeof fetch, url: string, timeoutMs: number): Promise<OriginAnswer> {
  try {
    const response = await fetchFn(url, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(Math.max(1, timeoutMs)) });
    const cache = response.headers.get('cf-cache-status');
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => {});
      return { etag: null, cache, metadataRelease: null };
    }
    const text = await readCapped(response, MAX_POINTER_BYTES);
    if (text === null) return { etag: null, cache, metadataRelease: null };
    const body: unknown = JSON.parse(text);
    if (body === null || typeof body !== 'object') return { etag: null, cache, metadataRelease: null };
    const { etag, metadata } = body as { etag?: unknown; metadata?: unknown };
    const release = metadata !== null && typeof metadata === 'object' ? (metadata as { release?: unknown }).release : undefined;
    return {
      etag: typeof etag === 'string' ? etag.replaceAll('"', '') : null,
      cache,
      metadataRelease: typeof release === 'number' && Number.isSafeInteger(release) ? release : null,
    };
  } catch {
    return { etag: null, cache: null, metadataRelease: null };
  }
}

/** One poll: true when the URL answers 200 with a JSON object whose `release` is at least `release`. */
async function servesRelease(fetchFn: typeof fetch, url: string, release: number, timeoutMs: number): Promise<boolean> {
  try {
    const response = await fetchFn(url, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(Math.max(1, timeoutMs)) });
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => {});
      return false;
    }
    const text = await readCapped(response, MAX_POINTER_BYTES);
    if (text === null) return false;
    const body: unknown = JSON.parse(text);
    if (body === null || typeof body !== 'object') return false;
    const served = (body as { release?: unknown }).release;
    return typeof served === 'number' && Number.isSafeInteger(served) && served >= release;
  } catch {
    return false;
  }
}

/**
 * The body as UTF-8 text, or null when it is larger than `maxBytes` (by its declared length or as
 * read; reading stops at the cap and the rest is cancelled).
 */
async function readCapped(response: Response, maxBytes: number): Promise<string | null> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));
