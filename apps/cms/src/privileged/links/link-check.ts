// The sweep's weekly link check (ST-03; decisions 113 and 118; architecture §8.4): reads the addresses in what each
// tenant has published, asks the few that are due, and records what they answered. Where the switch `link_check` is on.
//
// The database holds the addresses and says whose turn it is, when, and what the answers add up to
// (20270103110000_link_check.sql); ask.ts asks, by rules of its own (§8.1). Here is only what a run does:
//
//   1. Every tenant's newest delivered release is read, before anything is asked, so that a link an editor has taken
//      out or corrected is off the list with this sweep. That takes no request to anyone.
//   2. LINKS_PER_SWEEP addresses at most, one at a time, with a pause before a host that was asked in this run.
import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { readBundle } from '../worker/bundles';
import { supabaseReleaseStorage } from '../worker/build-release';
import { mediaPrefix } from '../worker/deliver';
import { failureCodeOf } from '../worker/failure-code';
import { isMissingFunction } from '../worker/proofs';
import { callRpc } from '../worker/rpc';
import { ASK_TIMEOUT_MS, askLink, type Answer, type Verdict } from './ask';
import { askedAt, linksIn } from './links-in';

/** Addresses asked in one sweep at most: a site with 300 links is through them in an hour. */
export const LINKS_PER_SWEEP = 5;
/** Releases read in one sweep at most. */
export const READS_PER_SWEEP = 10;
/** Before a host that was asked already in this run is asked again. */
export const HOST_PAUSE_MS = 2_000;
/** Nothing is begun with less than this left of the run: a pause and an address that takes all its time, then the rest of the run's own work. */
export const ASK_MARGIN_MS = HOST_PAUSE_MS + ASK_TIMEOUT_MS + 20_000;

type ToRead = { release_id: string; tenant_slug: string; release_number: number; bundle_path: string };
type Claimed = { tenant_id: string; address: string; claimed_at: string };

export type LinkCheckOptions = {
  now?: () => number;
  runDeadline?: number;
  /** The tests' own; the sweep gives neither. */
  ask?: (address: string) => Promise<Answer>;
  pause?: (ms: number) => Promise<void>;
};

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** A status as HTTP has them; the table holds no other. */
const httpStatus = (status: number | null): number | null => (status !== null && status >= 100 && status <= 999 ? status : null);

async function readReleases(db: SupabaseClient, outOfTime: () => boolean): Promise<void> {
  const releases = (await callRpc<ToRead[] | null>(db, 'worker_begin_link_check', { p_limit: READS_PER_SWEEP })) ?? [];
  if (releases.length === 0) return;
  const storage = supabaseReleaseStorage(db);
  for (const release of releases) {
    if (outOfTime()) return;
    try {
      const links = linksIn(await readBundle(storage, release.bundle_path, release.tenant_slug, release.release_number), mediaPrefix());
      await callRpc(db, 'worker_store_links', { p_release_id: release.release_id, p_links: [...links].map(([address, entries]) => ({ address, entries })) });
    } catch (error) {
      // The next sweep lists it again, and asks nothing for the tenant until it is read.
      console.error(`[link-check] release ${release.release_number} of ${release.tenant_slug} could not be read:`, failureCodeOf(error));
    }
  }
}

/**
 * One run. **Never throws,** and nothing here is a failed step of the sweep. It logs counts and codes, never an address.
 * A result that couldn't be written is not lost: the address is still due once its claim has run out.
 */
export async function checkLinks(db: SupabaseClient, options: LinkCheckOptions = {}): Promise<void> {
  const { now = Date.now, ask = (address: string) => askLink(address), pause = wait } = options;
  const outOfTime = () => options.runDeadline !== undefined && options.runDeadline - Date.now() < ASK_MARGIN_MS;
  const counts: Record<Verdict, number> = { works: 0, gone: 0, unclear: 0 };
  try {
    if (outOfTime()) return;
    await readReleases(db, outOfTime);
    const asked = new Set<string>();
    for (let n = 0; n < LINKS_PER_SWEEP && !outOfTime(); n += 1) {
      const at = () => new Date(now()).toISOString();
      const [claim] = (await callRpc<Claimed[] | null>(db, 'worker_claim_link', { p_now: at() })) ?? [];
      if (claim === undefined) break;
      const address = askedAt(claim.address);
      const { host } = new URL(address);
      if (asked.has(host)) await pause(HOST_PAUSE_MS);
      asked.add(host);
      const { verdict, status } = await ask(address);
      await callRpc(db, 'worker_record_link', { p_tenant_id: claim.tenant_id, p_address: claim.address, p_claimed_at: claim.claimed_at, p_verdict: verdict, p_status: httpStatus(status), p_now: at() });
      counts[verdict] += 1;
    }
  } catch (error) {
    if (isMissingFunction(error)) console.warn('[link-check] skipped, the database lacks a function it reads');
    else console.error('[link-check] the step failed:', failureCodeOf(error));
  }
  if (counts.works + counts.gone + counts.unclear > 0) console.info('[link-check]', counts);
}
