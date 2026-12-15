import { readJson } from '../read-fetch';
import type { Publisher } from '../revisions';

/**
 * Who published the revisions in an entry's history, from the tenant's publishers route: a plain
 * request, outside the server actions' queue, so it never holds up an autosave. Null when it could
 * not be read. Never rejects.
 */
export async function loadPublishers(tenantSlug: string, entryId: string): Promise<Publisher[] | null> {
  const answer = await readJson(`/t/${encodeURIComponent(tenantSlug)}/account/publishers?entry=${encodeURIComponent(entryId)}`);
  const publishers = answer.ok ? (answer.body as { publishers?: unknown } | null)?.publishers : null;
  return Array.isArray(publishers) ? (publishers as Publisher[]) : null;
}
