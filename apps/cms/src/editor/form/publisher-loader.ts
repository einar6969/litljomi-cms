import type { HistoryCursor } from '../history';
import { readJson } from '../read-fetch';
import type { Publisher } from '../revisions';

/** The names one page of a history needs: who published or withdrew, and who last saved the draft (null when nobody is to be named). */
export type HistoryNames = { publishers: Publisher[]; savedBy: string | null; draftVersion: number | null };

/**
 * The names for the page of an entry's history that starts at `before` (null: the first), from the
 * tenant's publishers route: a plain request, outside the server actions' queue, so it never holds up
 * an autosave. Null when they could not be read. Never rejects.
 */
export async function loadPublishers(tenantSlug: string, entryId: string, before: HistoryCursor | null = null): Promise<HistoryNames | null> {
  const query = new URLSearchParams({ entry: entryId, ...(before ?? {}) });
  const answer = await readJson(`/t/${encodeURIComponent(tenantSlug)}/account/publishers?${query.toString()}`);
  const body = answer.ok ? (answer.body as { publishers?: unknown; savedBy?: unknown; draftVersion?: unknown } | null) : null;
  if (!Array.isArray(body?.publishers)) return null;
  return { publishers: body.publishers as Publisher[], savedBy: typeof body.savedBy === 'string' ? body.savedBy : null, draftVersion: typeof body.draftVersion === 'number' ? body.draftVersion : null };
}
