import 'server-only';
import { choosesAddress } from '@litljomi/cms-schema';
import { isAddress, type Address, type AddressRead, type AddressRefusal, type AddressResult, type ShownAddress } from '@/editor/address';
import { slugBase } from '@/editor/slug';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getModule } from '@/modules/registry';
import { setFreeSlug, syncSlug } from './auto-slug';
import { failureOf, loadEntryContext, type ApiError, type EntryContext } from './entry-context';
import { readEntryDetail, type EntryDetail } from './entry-detail';
import { entrySiteLink, readSiteBase } from './site-link';

// An address an editor chooses before the entry's first publication (decision 122.6; the rule:
// docs/plans/chosen-address.md). Everything runs with the editor's own session. The module says which types
// allow it, and that is asked here, since the database knows no module; everything else the database decides.

/** Whether the tenant's module lets an editor choose the address of an entry of the type. */
export const mayChooseAddress = (tenantSlug: string, type: string): boolean => {
  const manifest = getModule(tenantSlug);
  return manifest !== undefined && choosesAddress(manifest, type);
};

/** Stands in for the slug while the address around it is read. No slug can be it. */
const PLACE = 'SLUG--PLACE';

/**
 * What stands around the slug in the entry's address, by the module's `path`: with the site's own address where it has one, else
 * from the site's root. Null where the path isn't the slug's once and plainly: there is then no address to choose.
 */
export function addressAround(siteBase: string | null, tenantSlug: string, type: string, entryId: string): Pick<Address, 'before' | 'after'> | null {
  // Without a site the path is read at an address that is then taken off again.
  const nowhere = 'https://site.invalid';
  const whole = entrySiteLink(siteBase ?? nowhere, tenantSlug, type, { id: entryId, slug: PLACE });
  const parts = whole?.split(PLACE) ?? [];
  if (parts.length !== 2) return null;
  return { before: siteBase === null ? parts[0]!.slice(nowhere.length) : parts[0]!, after: parts[1]! };
}

/**
 * The address of an entry as it was read. Where the module allows a choice, until the first publication; and where it allows none (any more),
 * only one that was chosen, which can then be given up: without the option the address follows the title (decision 81).
 */
export function addressOf(siteBase: string | null, tenantSlug: string, entryId: string, entry: Pick<EntryDetail, 'type' | 'slug' | 'slug_chosen' | 'first_published_at' | 'status'>): AddressRead {
  const offered = mayChooseAddress(tenantSlug, entry.type);
  const chosen = entry.slug_chosen === true;
  if (!offered && !chosen) return null;
  if (entry.first_published_at !== null) return 'published';
  if (entry.status === 'archived') return 'trashed';
  const around = addressAround(siteBase, tenantSlug, entry.type, entryId);
  return around && { ...around, slug: entry.slug, chosen, offered };
}

/** The entry's address as it is now, or why there is none to change. Null for an entry the caller can't see too. Throws when it can't be read. */
export async function readAddress(client: SupabaseClient, entryId: string): Promise<AddressRead> {
  const context = await loadEntryContext(client, entryId);
  return context && readAddressIn(client, context);
}

async function readAddressIn(client: SupabaseClient, context: EntryContext): Promise<AddressRead> {
  const [base, { data, error }] = await Promise.all([readSiteBase(client, context.tenantId), readEntryDetail(client, context.entryId, context.tenantId)]);
  if (error) throw new Error(`entry_detail_by_id: ${error.code}`);
  return data && addressOf(base, context.tenantSlug, context.entryId, data);
}

/**
 * Whether the address is another than the page showed as its editor asked for a publication. A choice doesn't raise the draft's version, so
 * the version alone doesn't tell, and what is published is locked for good. False for an entry that has been published: its address is
 * locked already. Throws when it can't be read.
 */
export async function addressMoved(client: SupabaseClient, context: EntryContext, shown: ShownAddress): Promise<boolean> {
  const { data, error } = await readEntryDetail(client, context.entryId, context.tenantId);
  if (error) throw new Error(`entry_detail_by_id: ${error.code}`);
  return data !== null && data.first_published_at === null && (data.slug !== shown.slug || (data.slug_chosen === true) !== shown.chosen);
}

const REFUSALS: Record<string, AddressRefusal> = { slug_taken: 'taken', slug_locked: 'published', trashed: 'trashed', draft_locked: 'scheduled', in_flight: 'publishing' };
const refused = (error: ApiError, status?: number): { ok: false; code: AddressRefusal } => {
  const own = error.code === 'P0001' ? REFUSALS[error.message ?? ''] : undefined;
  return { ok: false, code: own ?? (failureOf({ error, status }) === 'auth' ? 'auth' : 'error') };
};

/** The change is made: a read that fails after it is no failure of the change. */
const changed = async (client: SupabaseClient, context: EntryContext): Promise<AddressResult> => ({ ok: true, address: await readAddressIn(client, context).catch(() => undefined) });

/** What was typed, as a slug, becomes the entry's address and stays. A taken one is refused, never numbered: it is the editor's to choose another. */
export async function chooseAddress(client: SupabaseClient, entryId: string, typed: string): Promise<AddressResult> {
  const slug = slugBase(typed);
  if (slug === '') return { ok: false, code: 'empty' };
  const context = await loadEntryContext(client, entryId);
  if (!context || !mayChooseAddress(context.tenantSlug, context.type.name)) return { ok: false, code: 'error' };
  const { error, status } = await client.rpc('choose_slug', { p_entry_id: context.entryId, p_slug: slug, p_chosen: true });
  if (error) return refused(error, status);
  return changed(client, context);
}

/** The saved draft's title, as the lists have it. */
async function savedTitle(client: SupabaseClient, entryId: string): Promise<{ slug: string | null; title: string | null }> {
  const { data, error } = await client.from('entry_list').select('slug, title').eq('id', entryId).maybeSingle();
  if (error) throw new Error(`entry_list: ${error.code}`);
  return (data as { slug: string | null; title: string | null } | null) ?? { slug: null, title: null };
}

/**
 * The address follows the title again, at once: from the title as it is saved, with a number if it is taken, and none where the title
 * gives none. The title is read again after it: a save that landed in between was refused the address, since it was still a
 * chosen one. Also where the module no longer lets one be chosen: that is the way back to the title's.
 */
export async function giveUpAddress(client: SupabaseClient, entryId: string): Promise<AddressResult> {
  const context = await loadEntryContext(client, entryId);
  if (!context) return { ok: false, code: 'error' };
  const now = await readAddressIn(client, context);
  if (!isAddress(now)) return { ok: false, code: now ?? 'error' };
  if (now.chosen) {
    const { title } = await savedTitle(client, context.entryId);
    const base = slugBase(title);
    const set = (slug: string | null) => client.rpc('choose_slug', { p_entry_id: context.entryId, p_slug: slug, p_chosen: false });
    const { error, status } = (base === '' ? await set(null) : await setFreeSlug(base, set)) ?? { error: null };
    // Taken here means that no number was free, which is no choice of the editor's.
    if (error) return error.message === 'slug_taken' ? { ok: false, code: 'error' } : refused(error, status);
    const after = await savedTitle(client, context.entryId).catch(() => null);
    if (after && after.title !== title) await syncSlug(client, context.entryId, after.slug, after.title);
  }
  return changed(client, context);
}

/**
 * After an entry was taken out of the trash: one never published whose address another entry had taken meanwhile has none
 * (`api.restore_entry`), and gets the one its title makes here, where the page shows it. For any other type it waits for the next save, as
 * it always has. The restore is done, so this never fails it.
 */
export async function addressAfterRestore(client: SupabaseClient, context: EntryContext): Promise<void> {
  if (!mayChooseAddress(context.tenantSlug, context.type.name)) return;
  const now = await savedTitle(client, context.entryId).catch(() => null);
  if (now && now.slug === null) await syncSlug(client, context.entryId, null, now.title);
}
