import 'server-only';
import { slugBase } from '@/editor/slug';
import type { SupabaseClient } from '@/lib/supabase/types';
import { failureOf, type ApiError, type ApiFailure, type ApiResult } from './entry-context';

export { slugBase };

const MAX_TRIES = 50;

/** True when `slug` is the base, or the base with the number a taken slug got. */
export function slugFits(slug: string | null, base: string): boolean {
  if (slug === null) return false;
  return slug === base || (slug.startsWith(`${base}-`) && /^\d+$/.test(slug.slice(base.length + 1)));
}

type Refused = ApiResult & { error: ApiError };

/** Sets the base, or the base with the first number that isn't taken. Null once one is set, else the answer that stopped it: `slug_taken` when no number was free. */
export async function setFreeSlug(base: string, set: (slug: string) => PromiseLike<ApiResult>): Promise<Refused | null> {
  let last: Refused | null = null;
  for (let n = 1; n <= MAX_TRIES; n += 1) {
    const { error, status } = await set(n === 1 ? base : `${base}-${n}`);
    if (!error) return null;
    last = { error, status };
    if (failureOf(last) !== 'slug_taken') break;
  }
  return last;
}

/** The address is not the title's to change: it is locked by the first publish, or was chosen. */
const LEFT_ALONE: readonly ApiFailure[] = ['slug_locked', 'slug_chosen'];

/**
 * Keeps an entry's slug in step with its title (decision 81).
 * It runs after a draft is saved and writes only when the title has moved away from the slug, since
 * a slug change is audited (§4.7). A taken slug gets a number. Once the entry is published the
 * database answers `slug_locked` and the slug stays (§4.3).
 *
 * **A slug an editor chose stays too** (decision 122.6): the database answers `slug_chosen`. It is asked each time and
 * not looked up here, for the choice may have been made, or given up, after this save read the entry.
 *
 * **`draft_locked` here is a narrow order, and is logged:** another page set a time for the version this save made, between the save and
 * this. The address then stands still at what the older title gave (docs/architecture.md §6.1).
 *
 * The save has already succeeded, so this never fails it: the next save tries again, and a publish
 * without a slug names the problem itself.
 */
export async function syncSlug(client: SupabaseClient, entryId: string, current: string | null, title: string | null): Promise<void> {
  const base = slugBase(title);
  if (base === '' || slugFits(current, base)) return;
  try {
    const refused = await setFreeSlug(base, (slug) => client.rpc('set_slug', { p_entry_id: entryId, p_slug: slug }));
    if (!refused) return;
    const failure = failureOf(refused);
    if (LEFT_ALONE.includes(failure)) return;
    if (failure === 'draft_locked') {
      console.error(`auto slug left behind: draft_locked, entry ${entryId}`);
      return;
    }
    console.error(failure === 'slug_taken' ? 'auto slug failed: no free number' : `auto slug failed: ${refused.error.code ?? failure}`);
  } catch {
    console.error('auto slug failed: threw');
  }
}
