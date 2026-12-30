import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { OverviewEntry, Read } from '../overview';
import { featureEnabled } from './feature-switch';
import { withEntries } from './people';
import { rows } from './tenant-overview';

// What the weekly link check has found (20270103110000_link_check.sql; ST-03), read with the editor's own session:
// RLS decides the rows, and the read is scoped to the tenant besides. `api.link_list` has none where the switch
// `link_check` is off.

export type LinkState = 'broken' | 'repaired' | 'uncertain';
export type CheckedLink = { address: string; state: LinkState; first_failed_at: string | null; broken_at: string | null; repaired_at: string | null; last_checked_at: string | null; entry_ids: string[] };
export type ListedLink = { link: CheckedLink; entries: OverviewEntry[] };

/** The most addresses the page lists. Read broken, then repaired, then uncertain (the alphabet's order too), so what is lost is uncertain first. */
export const LINKS_LISTED = 500;

/** Every address with something to say of it in these states, once, with the live entries it is in; one that is in none any more is left out. */
export async function readLinks(client: SupabaseClient, tenantId: string, states: readonly LinkState[]): Promise<Read<ListedLink[]>> {
  const found = await rows<CheckedLink>(
    client.from('link_list').select('address, state, first_failed_at, broken_at, repaired_at, last_checked_at, entry_ids').eq('tenant_id', tenantId).in('state', [...states]).order('state').order('address').limit(LINKS_LISTED),
  );
  if (!found.ok) return found;
  const placed = await withEntries(client, tenantId, { ok: true, value: found.value.flatMap(({ address, entry_ids }) => entry_ids.map((entry_id) => ({ entry_id, address }))) });
  if (!placed.ok) return placed;
  const entries = new Map<string, OverviewEntry[]>();
  for (const { item, entry } of placed.value) entries.set(item.address, [...(entries.get(item.address) ?? []), entry]);
  return { ok: true, value: found.value.flatMap((link) => { const at = entries.get(link.address); return at ? [{ link, entries: at }] : []; }) };
}

/** `newest`: when the latest of them was found broken, not when it first failed, or repaired (editor/home/links-line.ts). */
export type LinkCounts = { broken: number; repaired: number; newest: string | null };

/** What the start page says. Unread is said only where the check is on; the switch is asked then alone, for the view itself is empty without it. */
export async function readLinkCounts(client: SupabaseClient, tenantId: string): Promise<Read<LinkCounts>> {
  const links = await readLinks(client, tenantId, ['broken', 'repaired']);
  if (!links.ok) return (await featureEnabled(client, 'link_check', tenantId)) ? links : { ok: true, value: { broken: 0, repaired: 0, newest: null } };
  const count = (state: LinkState) => links.value.filter(({ link }) => link.state === state).length;
  const found = links.value.flatMap(({ link }) => (link.state === 'repaired' ? link.repaired_at : link.broken_at) ?? []).sort((a, b) => Date.parse(a) - Date.parse(b));
  return { ok: true, value: { broken: count('broken'), repaired: count('repaired'), newest: found.at(-1) ?? null } };
}

/**
 * Since when the link check has asked every one of the tenant's addresses, for the quiet start page (SI-02): null where
 * it is off, or has any still to ask. As for the counts, a failed read is said only where the check is on.
 */
export async function readLinksCheckedAt(client: SupabaseClient, tenantId: string): Promise<Read<string | null>> {
  const found = await rows<{ last_checked_at: string | null }>(client.from('link_check_days').select('last_checked_at').eq('tenant_id', tenantId).limit(1));
  if (found.ok) return { ok: true, value: found.value[0]?.last_checked_at ?? null };
  return (await featureEnabled(client, 'link_check', tenantId)) ? found : { ok: true, value: null };
}
