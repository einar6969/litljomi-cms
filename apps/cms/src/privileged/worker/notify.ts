// Worker step 3a: the signed revalidation webhook (spec §7.3, §7.4, §8.2; plan Task 21, decision 35).
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signWebhook } from '@litljomi/cms-sdk';

/** How long one notification may take before it counts as failed. */
export const NOTIFY_TIMEOUT_MS = 10_000;
/** At most this much of the site's answer is read, for its capability (Phase 1b). */
export const MAX_REPLY_BYTES = 1024;

/**
 * Whether the site reads the current release from Storage's origin route (SDK 0.3.0 and later
 * answer `"pointer": "origin"`, docs-1.0:docs/plans/2026-12-03-publish-latency.md §4.5). Anything else,
 * including an unreadable answer, is a site that reads the CDN pointer (`legacy`).
 */
export type SitePointer = 'origin' | 'legacy';

export type NotifyTarget = { revalidate_url: string; webhook_secrets: string[] };
export type NotifyPayload = { tenant: string; release: number };

/**
 * POSTs `{ tenant, release }` to the site's revalidation route, signed (HMAC-SHA256 over
 * `${timestamp}.${body}`) with `webhook_secrets[0]` (§7.3). `ok` is a 2xx answer. Never throws:
 * an empty secret list (nothing to sign with; the site is not called), a network error or the
 * timeout give `{ ok: false, status: 0 }`. A redirect is not followed, so the signed request goes
 * only to the configured URL; its 3xx status is returned as not ok.
 */
export async function notifySite(
  site: NotifyTarget,
  payload: NotifyPayload,
  options: { timeoutMs?: number; now?: () => number } = {},
): Promise<{ ok: boolean; status: number; pointer: SitePointer }> {
  const secret = site.webhook_secrets[0];
  if (!secret) return { ok: false, status: 0, pointer: 'legacy' };
  const body = JSON.stringify({ tenant: payload.tenant, release: payload.release });
  const timestamp = Math.floor((options.now ?? Date.now)() / 1000);
  try {
    const response = await fetch(site.revalidate_url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SIGNATURE_HEADER]: signWebhook(body, secret, timestamp),
        [TIMESTAMP_HEADER]: String(timestamp),
      },
      body,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(options.timeoutMs ?? NOTIFY_TIMEOUT_MS),
    });
    const ok = response.status >= 200 && response.status < 300;
    const pointer = ok ? await replyPointer(response) : 'legacy';
    if (!ok) await response.body?.cancel().catch(() => {});
    return { ok, status: response.status, pointer };
  } catch {
    return { ok: false, status: 0, pointer: 'legacy' };
  }
}

/**
 * The capability in a 2xx answer: `origin` only for a JSON object whose `pointer` is "origin", read
 * up to MAX_REPLY_BYTES (the rest is cancelled). Never throws; the notification's own timeout bounds
 * the read.
 */
async function replyPointer(response: Response): Promise<SitePointer> {
  try {
    if (response.body === null) return 'legacy';
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REPLY_BYTES) {
        await reader.cancel().catch(() => {});
        return 'legacy';
      }
      chunks.push(value);
    }
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return body !== null && typeof body === 'object' && (body as { pointer?: unknown }).pointer === 'origin' ? 'origin' : 'legacy';
  } catch {
    return 'legacy';
  }
}
