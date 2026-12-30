import 'server-only';
import type { StructureNode } from '@litljomi/cms-schema';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { Read } from '../overview';
import { overviewTypes } from '../overview';
import { readLinkCounts, readLinksCheckedAt, type LinkCounts } from './links';
import { readChangedEntries, readDueNotes, readReviews, type ChangedEntry, type DueNote, type TypeReview } from './people';
import { readAgenda, type Agenda } from './schedule';
import { readRefs, thumbsOf } from './tenant-overview';

// What the start page reads of people working together (decision 117), beside the overview. Each part fails on
// its own, and the page says which (HomeView): „not read“ is never shown as „nothing waits“.
//
// **The changes are read here, on the server, before `<NoteVisit>` on the page says that the reader came**
// (editor/here.ts), so that what they are told of is what was new when they arrived.

export type HomePeople = {
  /** The dated notes whose day has come, the longest due first. */
  due: Read<DueNote[]>;
  /** There are more of them than `due` holds. */
  moreDue: boolean;
  /** The types that have stood too long, the longest first. */
  stale: Read<TypeReview[]>;
  /** What somebody else changed since the reader's last visit, newest first, and their pictures. */
  changes: Read<ChangedEntry[]>;
  changeThumbs: ReadonlyMap<string, string | null>;
  /** What is set to happen by itself, the soonest first (decision 113.1). */
  agenda: Agenda;
  /** How many links in what is published don't work, and how many work again (ST-03). */
  links: Read<LinkCounts>;
  /** When the link check last asked one of them; null where it is off or has asked none. */
  linksCheckedAt: Read<string | null>;
};

export async function loadHomePeople(
  client: SupabaseClient,
  { tenantId, structure, review, mediaPathOf, now }: { tenantId: string; structure: StructureNode[]; review: Readonly<Record<string, number>>; mediaPathOf: (type: string) => string | null; now: Date },
): Promise<HomePeople> {
  const [{ due, more: moreDue }, reviews, changes, agenda, links, linksCheckedAt] = await Promise.all([readDueNotes(client, tenantId, now), readReviews(client, tenantId, review, now), readChangedEntries(client, tenantId), readAgenda(client, tenantId), readLinkCounts(client, tenantId), readLinksCheckedAt(client, tenantId)]);
  const stale: Read<TypeReview[]> = reviews.ok ? { ok: true, value: reviews.value.filter((r) => r.stale).sort((a, b) => a.reviewed.on.localeCompare(b.reviewed.on)) } : reviews;
  const { list, singletons } = overviewTypes(structure);
  const known = new Set([...list, ...singletons].map((item) => item.type));
  const pathOf = (type: string) => (known.has(type) ? mediaPathOf(type) : null);
  const types = new Map((changes.ok ? changes.value : []).map(({ entry }) => [entry.id, entry.type]));
  const pictured = [...types].flatMap(([id, type]) => (pathOf(type) === null ? [] : [id]));
  // A picture is decoration: a failed read leaves the rows without one.
  const refs = pictured.length === 0 ? { ok: true as const, value: [] } : await readRefs(client, tenantId, pictured);
  return { due, moreDue, stale, changes, changeThumbs: thumbsOf(types, refs, pathOf), agenda, links, linksCheckedAt };
}
