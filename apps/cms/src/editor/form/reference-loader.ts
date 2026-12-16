import type { ReferenceOption } from '@/editor/server/reference-options';
import { readJson } from '../read-fetch';

export type ReferenceOptionsResult = { ok: true; options: ReferenceOption[]; truncated: boolean; facets: string[] } | { ok: false; code: 'invalid' | 'auth' | 'error' };

/** The reference-options route of a tenant, for the given content types. */
export const referenceOptionsUrl = (tenantSlug: string, types: readonly string[]): string =>
  `/t/${encodeURIComponent(tenantSlug)}/reference-options?types=${types.map(encodeURIComponent).join(',')}`;

// Requests on their way, by address: fields that ask for the same types while one is out share it.
const inFlight = new Map<string, Promise<ReferenceOptionsResult>>();

async function request(url: string): Promise<ReferenceOptionsResult> {
  const answer = await readJson(url);
  if (!answer.ok) return answer;
  const { options, truncated, facets } = (answer.body ?? {}) as { options?: unknown; truncated?: unknown; facets?: unknown };
  if (!Array.isArray(options) || typeof truncated !== 'boolean') return { ok: false, code: 'error' };
  return { ok: true, options: options as ReferenceOption[], truncated, facets: Array.isArray(facets) ? facets.filter((f) => typeof f === 'string') : [] };
}

/**
 * The entries a reference field may point to (§5.2), from the tenant's reference-options route: a
 * plain request, outside the server actions' queue. Nothing is kept once it has answered, so a
 * retry or a later mount reads again. Never rejects.
 */
export function loadReferenceOptions(tenantSlug: string, types: readonly string[]): Promise<ReferenceOptionsResult> {
  if (types.length === 0) return Promise.resolve({ ok: false, code: 'invalid' });
  const url = referenceOptionsUrl(tenantSlug, types);
  const shared = inFlight.get(url);
  if (shared) return shared;
  const pending = request(url).finally(() => inFlight.delete(url));
  inFlight.set(url, pending);
  return pending;
}
