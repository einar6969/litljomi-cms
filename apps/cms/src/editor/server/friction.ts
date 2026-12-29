import 'server-only';
import { after } from 'next/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { Friction } from '../friction';

/** How long a count may take before it is given up. Nobody waits for it: it runs after the answer. */
const RECORD_MS = 2_000;

/**
 * Adds one to the friction record (SV-10; `api.record_friction`, §4.6) with the editor's own session,
 * after the answer has been sent, so an editor never waits for it. It takes a kind and one of its reasons
 * and nothing else. A count that fails is lost: it never throws, and nothing is logged.
 */
export function recordFriction(client: SupabaseClient, ...[kind, reason]: Friction): void {
  try {
    after(async () => {
      try {
        await client.rpc('record_friction', { p_kind: kind, p_reason: reason }).abortSignal(AbortSignal.timeout(RECORD_MS));
      } catch {
        // Lost, and nothing depends on it.
      }
    });
  } catch {
    // Outside a request there is no „after“.
  }
}
