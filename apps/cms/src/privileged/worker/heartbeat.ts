import 'server-only';

/**
 * The sweep's heartbeat (§8.4): after a sweep in which no step failed, production calls the address
 * in CMS_HEARTBEAT_URL, at a monitoring service outside the platform. When the calls stop, that
 * service emails the platform admin. So it also speaks up when the worker can't: the cron has
 * stopped, the CMS is down, or the database that alerts are recorded in can't be reached.
 *
 * The address is a secret: whoever has it can report a healthy sweep, or a failed one. It is never
 * logged, nor is an error of the call, whose message or cause can quote it. (Vercel's own record of
 * a function's outgoing requests is outside this code's reach: accepted in decision 88.)
 */
export const HEARTBEAT_TIMEOUT_MS = 3_000;

export type HeartbeatResult = 'sent' | 'off' | 'failed';

type HeartbeatEnv = { VERCEL_ENV?: string | undefined; CMS_HEARTBEAT_URL?: string | undefined };

/**
 * Sends one heartbeat. Off outside production and when no address is set. Never throws and never
 * waits longer than the timeout: a failure is one line in the log, and changes nothing for the sweep.
 */
export async function sendHeartbeat(
  env: HeartbeatEnv = process.env as HeartbeatEnv,
  timeoutMs: number = HEARTBEAT_TIMEOUT_MS,
): Promise<HeartbeatResult> {
  const address = env.CMS_HEARTBEAT_URL?.trim();
  if (env.VERCEL_ENV !== 'production' || !address) return 'off';
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return failed('CMS_HEARTBEAT_URL is not an address');
  }
  if (url.protocol !== 'https:') return failed('CMS_HEARTBEAT_URL must be https');
  try {
    // A redirect could carry the address elsewhere: it is not followed, and counts as a failure.
    const response = await fetch(url, { method: 'POST', cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    await response.body?.cancel().catch(() => {});
    return response.ok ? 'sent' : failed(`HTTP ${response.status}`);
  } catch (error) {
    return failed(error instanceof Error && error.name === 'TimeoutError' ? `no answer within ${timeoutMs} ms` : 'the call failed');
  }
}

function failed(reason: string): 'failed' {
  console.warn(`[cms-worker] heartbeat not sent: ${reason}`);
  return 'failed';
}
