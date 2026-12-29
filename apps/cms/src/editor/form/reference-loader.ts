import type { ReferenceOption, ReferenceQuery } from '@/editor/server/reference-options';
import { readJson } from '../read-fetch';

export type ReferenceOptionsResult = { ok: true; options: ReferenceOption[]; truncated: boolean; facets: string[] } | { ok: false; code: 'invalid' | 'auth' | 'error' };

/** The reference-options route of a tenant, for the given content types, and what is asked for among their entries. */
export function referenceOptionsUrl(tenantSlug: string, types: readonly string[], ask: ReferenceQuery = {}): string {
  const asked = new URLSearchParams();
  if ('ids' in ask) asked.set('ids', ask.ids.join(','));
  else {
    if (ask.q) asked.set('q', ask.q);
    if (ask.facet) asked.set('facet', ask.facet);
    if (ask.page && ask.page > 1) asked.set('page', String(ask.page));
  }
  const more = asked.toString();
  return `/t/${encodeURIComponent(tenantSlug)}/reference-options?types=${types.map(encodeURIComponent).join(',')}${more ? `&${more}` : ''}`;
}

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
export function loadReferenceOptions(tenantSlug: string, types: readonly string[], ask?: ReferenceQuery): Promise<ReferenceOptionsResult> {
  if (types.length === 0) return Promise.resolve({ ok: false, code: 'invalid' });
  const url = referenceOptionsUrl(tenantSlug, types, ask);
  const shared = inFlight.get(url);
  if (shared) return shared;
  const pending = request(url).finally(() => inFlight.delete(url));
  inFlight.set(url, pending);
  return pending;
}
