import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { entryName } from '../entry-name';
import { entryHref } from '../entry-url';
import { sameValue } from '../form/conflict';
import { describeFields } from '../form/descriptors';
import { withoutAlts } from '../media/image-uses';
import type { SeveralEntry } from '../publish/several';
import { authOrError, loadEntryContext, type EntryContext } from './entry-context';
import { readEntryDetail, type EntryDetail } from './entry-detail';
import { readRevision } from './restore-revision';
import { saveDraftIn } from './save-draft';
import { toSaveable } from './update-draft-schema';

// Changes the media tools make to entries' drafts without their form (decision 116): the alt text of one
// use, and one file in another's place. Everything runs with the editor's own session, and a changed
// draft is saved as the form saves one (`saveDraftIn`: the type's validator, the version rule, the
// refs' and the text's triggers). Nothing here publishes.

type Data = Record<string, unknown>;

/**
 * `outdated`: the draft is of an older version of its type, which the editor brings up to date in the entry
 * itself (§5.3). `gone`: the change has nothing to change there. `same`: the draft is already as the change
 * would make it. `conflict`: somebody was saving, twice. `locked`: the draft waits for the time it is to be published.
 */
export type EditFailure = 'gone' | 'same' | 'outdated' | 'locked' | 'conflict' | 'auth' | 'error';
export type EditResult = { ok: true; context: EntryContext; before: EntryDetail; data: Data; version: number } | { ok: false; code: EditFailure };

const isObject = (value: unknown): value is Data => typeof value === 'object' && value !== null && !Array.isArray(value);

/** How often a change is tried on the newest draft: a second time when a save landed between the read and the write. */
const TRIES = 2;

/**
 * One change to an entry's draft: read as it is stored, changed, and saved at the very version it was
 * read at. A save that landed in between is `version_conflict`, and the change is made again on what
 * is there now, so nobody's words are put back or lost. `change` answers `gone` or `same` when it finds nothing to do.
 */
export async function editDraft(client: SupabaseClient, entryId: string, tenantId: string, change: (data: Data) => Data | 'gone' | 'same'): Promise<EditResult> {
  const context = await loadEntryContext(client, entryId);
  if (!context || context.tenantId !== tenantId) return { ok: false, code: 'gone' };
  for (let i = 0; i < TRIES; i += 1) {
    const read = await readEntryDetail(client, entryId, tenantId);
    if (read.error) return { ok: false, code: authOrError({ error: read.error, status: read.status }) };
    const before = read.data;
    if (!before || before.status === 'archived' || !isObject(before.data)) return { ok: false, code: 'gone' };
    if (before.schema_version !== context.type.version) return { ok: false, code: 'outdated' };
    const data = change(before.data);
    if (data === 'gone' || data === 'same') return { ok: false, code: data };
    const saved = await saveDraftIn(client, context, { entry: { expectedVersion: before.draft_version }, data, schemaVersion: context.type.version });
    if (saved.ok) return { ok: true, context, before, data, version: saved.version };
    if (saved.code !== 'version_conflict') return { ok: false, code: saved.code === 'auth' ? 'auth' : saved.code === 'draft_locked' ? 'locked' : 'error' };
  }
  return { ok: false, code: 'conflict' };
}

/** How a draft stands to what is published: the same, other in its images' alt texts alone, other in more, or never published (or taken off the site). */
export type Standing = 'same' | 'alts' | 'more' | 'unpublished';

/**
 * How a draft stands to the entry's published revision, both as a save would store them now (`toSaveable`).
 * What can't be compared is `more`: the editor is then sent to the entry, never offered to publish unread.
 */
export async function standingOf(client: SupabaseClient, context: EntryContext, draft: Pick<EntryDetail, 'data' | 'schema_version' | 'draft_version' | 'published_draft_version'>): Promise<Standing> {
  if (draft.published_draft_version === null) return 'unpublished';
  if (draft.published_draft_version === draft.draft_version) return 'same';
  const found = await client.from('revision_list').select('id').eq('entry_id', context.entryId).eq('tenant_id', context.tenantId).eq('is_published', true).maybeSingle();
  if (found.error) throw new Error(`revision_list: ${found.error.code}`);
  const revision = found.data ? await readRevision(client, context, (found.data as { id: string }).id) : null;
  if (!revision) return 'more';
  const [published, now] = [toSaveable(context.type, revision.data, revision.schema_version), toSaveable(context.type, draft.data, draft.schema_version)];
  if (!published.ok || !now.ok) return 'more';
  if (sameValue(published.data, now.data)) return 'same';
  return sameValue(withoutAlts(published.data), withoutAlts(now.data)) ? 'alts' : 'more';
}

/** An entry as the list of entries to publish shows it, at one version of its draft. */
export function severalEntry({ entryId, tenantSlug, type }: EntryContext, draft: Pick<EntryDetail, 'schema_version'> & { data: unknown }, version: number, group: SeveralEntry['group']): SeveralEntry {
  const saveable = toSaveable(type, draft.data, draft.schema_version);
  return {
    id: entryId,
    version,
    ...entryName(tenantSlug, type.name, saveable.ok ? saveable.columns.title : null),
    href: entryHref(tenantSlug, type.name, { id: entryId }),
    group,
    fieldLabels: Object.fromEntries(describeFields(type).map((f) => [f.key, f.label])),
  };
}

/**
 * The entries whose alt texts were written, each at the version its draft has now and in its group: only
 * alt texts waiting (`ready`), more than that (`more`), or never published (`unpublished`). One that has
 * nothing to publish, or that is gone, is absent.
 */
export async function altEntries(client: SupabaseClient, tenantId: string, entryIds: readonly string[]): Promise<SeveralEntry[]> {
  const entries = await eachOf(entryIds, async (id) => {
    const context = await loadEntryContext(client, id);
    if (!context || context.tenantId !== tenantId) return null;
    const read = await readEntryDetail(client, id, tenantId);
    if (read.error) throw new Error(`entry_detail_by_id: ${read.error.code}`);
    const draft = read.data;
    if (!draft || draft.status === 'archived') return null;
    const standing = await standingOf(client, context, draft);
    return standing === 'same' ? null : severalEntry(context, draft, draft.draft_version, standing === 'alts' ? 'ready' : standing);
  });
  return entries.filter((entry) => entry !== null);
}

/** Entries are read and saved this many at a time. */
const AT_ONCE = 4;

/** `work` for each of `items`, a few at a time, its answers in their order. */
export async function eachOf<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const answers: R[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) answers.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(work))));
  return answers;
}
