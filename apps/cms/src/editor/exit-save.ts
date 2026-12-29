import type { SaveDraftResult } from '@/app/(editor)/t/[tenant]/actions';
import { sameValue } from './form/conflict';

type Document = Record<string, unknown>;

/** The top-level fields that differ from the document the draft holds at the version named. */
export type Change = { set: Document; unset: string[] };

/** One save in a request that outlives the page; null when it can't be sent so, and nothing was sent. */
export type ExitSave = (entryId: string, expectedVersion: number, change: Change, over?: true) => Promise<SaveDraftResult> | null;

/** The first save of a form with no entry yet, the same way: everything written, and the form's key. */
export type ExitCreate = (key: string, data: Document) => Promise<SaveDraftResult> | null;

/** The most the endpoint reads, and the most a browser lets a page's `keepalive` requests carry in all. */
export const EXIT_BYTES = 64 * 1024;

/** What `next` changes in `stored`. A key without a value is no field: JSON has no word for it. */
export function changeOf(stored: Document, next: Document): Change {
  const keys = Object.keys(next).filter((key) => next[key] !== undefined);
  return {
    set: Object.fromEntries(keys.filter((key) => !Object.hasOwn(stored, key) || !sameValue(stored[key], next[key])).map((key) => [key, next[key]])),
    unset: Object.keys(stored).filter((key) => !Object.hasOwn(next, key) || next[key] === undefined),
  };
}

/**
 * The save of a form whose tab is hidden or closed (WR-13; spec §5.5): `POST /t/<tenant>/save-draft`
 * with `keepalive`, which the browser finishes though the page is gone. `fetch` and not `sendBeacon`,
 * because it sends JSON and because the page often lives on (another tab was chosen) and takes the answer
 * like any save's. It carries the changed fields alone: a browser refuses more than EXIT_BYTES so. When
 * they are more than that it answers null, and the caller sends an ordinary save.
 *
 * A redirect is the proxy's word that there is no session.
 */
export function exitSave({ tenantSlug, userId, schemaVersion }: Sender): ExitSave {
  return (entryId, expectedVersion, change, over) => send(tenantSlug, { user: userId, schemaVersion, entry: { id: entryId, expectedVersion, ...(over ? { over } : {}) }, ...change });
}

export function exitCreate({ tenantSlug, userId, schemaVersion, type }: Sender & { type: string }): ExitCreate {
  return (key, data) => send(tenantSlug, { user: userId, schemaVersion, create: { type, key }, set: changeOf({}, data).set });
}

type Sender = { tenantSlug: string; userId: string; schemaVersion: number };

function send(tenantSlug: string, message: Document): Promise<SaveDraftResult> | null {
  const body = JSON.stringify(message);
  if (new TextEncoder().encode(body).byteLength > EXIT_BYTES) return null;
  return post(`/t/${encodeURIComponent(tenantSlug)}/save-draft`, body);
}

async function post(url: string, body: string): Promise<SaveDraftResult> {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true, redirect: 'manual', credentials: 'same-origin', cache: 'no-store' });
  if (response.type === 'opaqueredirect' || response.status === 401) return { ok: false, code: 'auth' };
  if (response.status !== 200) return { ok: false, code: 'error' };
  return (await response.json()) as SaveDraftResult;
}
