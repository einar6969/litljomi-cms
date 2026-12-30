import 'server-only';
import { z } from 'zod';
import { ANSWER_COMMENT_MAX, ANSWER_NAME_MAX, SHARED_PREVIEW_KEY, showsSomething, type SharedPreviewInfo } from '@/lib/shared-preview';
import { sharedPreviewKeyHash } from '@/lib/shared-preview-key';
import { previewPages } from '@/lib/preview-pages';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getModule } from '@/modules/registry';
import type { ReleaseStorage } from '../worker/build-release';
import { callRpc, WorkerRpcError } from '../worker/rpc';
import { deliveredBundle, judgeDraft, type DraftRead } from './draft';
import { previewSite, siteLink } from './site-link';

/**
 * „Deila forskoðun“, the reader's side (architecture §7.5). A link's key is the authorization, and the only
 * one: no session is needed, read or looked at. It reads one question, opens the preview of one frozen copy
 * and takes an answer. The database says on every request whether the link is open
 * (`api.worker_shared_preview`), and whatever the reason it is not, and for a key there never was, the
 * answer here is the same, `ended`.
 *
 * The key is in the body of a POST and never in an address, and neither it nor anything the reader typed
 * is logged. Nothing is stored when a link is read or its preview opened (decision 117.3).
 */

/** An open link: its copy in the place of the draft. */
export type SharedDraft = DraftRead & { open: true; id: string; tenant_id: string; tenant_slug: string; tenant_name: string; question: string; copy: number };

/** The link with this id, for the preview endpoint: null when the id is no link's, so that an entry's may be meant. */
export const sharedPreviewById = (db: SupabaseClient, id: string): Promise<SharedDraft | { open: false } | null> =>
  callRpc(db, 'worker_shared_preview', { p_id: id, p_key_hash: null });

const openByKey = async (db: SupabaseClient, key: string): Promise<SharedDraft | null> => {
  const link = await callRpc<SharedDraft | { open: false } | null>(db, 'worker_shared_preview', { p_id: null, p_key_hash: sharedPreviewKeyHash(key) });
  return link?.open ? link : null;
};

export type SharedDeps = {
  /** The secret-key client (`createAdminClient`). */
  admin: SupabaseClient;
  /** The current time in Unix seconds. */
  nowSeconds: () => number;
  /** Reads the delivered bundle; defaults to the secret-key client's Storage API. */
  storage?: Pick<ReleaseStorage, 'download'>;
};

export type SharedFailure =
  /** No open link with this key, for whatever reason. */
  | 'ended'
  /** The copy has been replaced since the one the reader had. */
  | 'changed'
  /** The link has all the answers it takes. */
  | 'full'
  /** The link is open, but its site can't show the copy now. */
  | 'unavailable';

type Refused = { ok: false; failure: SharedFailure };
const refused = (failure: SharedFailure): Refused => ({ ok: false, failure });

export async function readShared(deps: SharedDeps, key: string): Promise<{ ok: true; link: SharedPreviewInfo } | Refused> {
  const link = await openByKey(deps.admin, key);
  if (!link) return refused('ended');
  return { ok: true, link: { workspace: link.tenant_name, question: link.question, copy: link.copy } };
}

/**
 * The site's address with a token whose `entry_id` is the link's own id: the endpoint looks for a link
 * first, so it opens that link's copy and never the entry's draft. `copy` is the one it opens.
 */
export async function openShared(deps: SharedDeps, key: string): Promise<{ ok: true; url: string; copy: number } | Refused> {
  const link = await openByKey(deps.admin, key);
  if (!link) return refused('ended');
  const site = await previewSite(deps.admin, link.tenant_id);
  if (!site.ok) return refused('unavailable');
  const bundle = await deliveredBundle(deps.admin, deps.storage, link.tenant_id, link.tenant_slug);
  const judged = judgeDraft(link.tenant_slug, link, bundle);
  if (!judged.ok) return refused('unavailable');
  const pages = previewPages(getModule(link.tenant_slug)!, { id: link.entry.id, type: link.entry.type, slug: judged.slug, sortAt: judged.sortAt }, bundle);
  const claims = { tenant: link.tenant_slug, entry_id: link.id, draft_version: link.draft.version };
  return { ok: true, url: siteLink(site, claims, pages[0] ?? '/', deps.nowSeconds()).url, copy: link.copy };
}

export type SharedAnswer = { key: string; copy: number; name: string; verdict: 'ok' | 'change'; comment?: string };

export async function answerShared(deps: Pick<SharedDeps, 'admin'>, answer: SharedAnswer): Promise<{ ok: true } | Refused> {
  const result = await callRpc<string>(deps.admin, 'worker_answer_shared_preview', {
    p_key_hash: sharedPreviewKeyHash(answer.key),
    p_copy: answer.copy,
    p_name: answer.name,
    p_verdict: answer.verdict,
    p_comment: answer.comment || null,
  });
  if (result === 'answered') return { ok: true };
  if (result === 'changed' || result === 'full') return refused(result);
  if (result === 'closed') return refused('ended');
  throw new Error('worker_answer_shared_preview: an answer that is not known');
}

// ---------------------------------------------------------------------------------------------
// HTTP

const STATUS: Record<SharedFailure, number> = { ended: 404, changed: 409, full: 409, unavailable: 409 };

const HEADERS = {
  'content-type': 'application/json',
  'cache-control': 'private, no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
};

const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: HEADERS });

/** More than the longest answer takes, whatever its letters. */
const BODY_MAX_BYTES = 32_768;

/** Undefined for a body that is too long, or not JSON. */
async function readJson(req: Request): Promise<unknown> {
  if (Number(req.headers.get('content-length') ?? 0) > BODY_MAX_BYTES || !req.body) return undefined;
  const parts: Uint8Array[] = [];
  let length = 0;
  const reader = req.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > BODY_MAX_BYTES) {
      await reader.cancel();
      return undefined;
    }
    parts.push(value);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
  } catch {
    return undefined;
  }
}

/**
 * One POST of the reader's page. Only from that page: the `Origin` is there and is the route's own, and the
 * body is JSON, so a form on another site sends nothing here. A key of another shape than ours is one there
 * is no link for, and gets that answer.
 */
async function handle<T extends { key: string }>(req: Request, shape: z.ZodType<T>, act: (input: T) => Promise<Response>): Promise<Response> {
  if (req.headers.get('origin') !== new URL(req.url).origin) return json(403, { error: 'forbidden' });
  if (!/^application\/json(\s*;|$)/i.test(req.headers.get('content-type') ?? '')) return json(400, { error: 'bad_request' });
  try {
    const parsed = shape.safeParse(await readJson(req));
    if (!parsed.success) return json(400, { error: 'bad_request' });
    if (!SHARED_PREVIEW_KEY.test(parsed.data.key)) return json(STATUS.ended, { error: 'ended' });
    return await act(parsed.data);
  } catch (error) {
    // Where it failed and the database's code. Not its message, which could quote what the reader typed.
    console.error('[cms-shared-preview] failed', error instanceof WorkerRpcError ? `${error.fn} ${error.failureCode}` : error instanceof Error ? error.name : 'unknown error');
    return json(500, { error: 'error' });
  }
}

const answered = (result: { ok: true } | Refused, value: () => unknown): Response => (result.ok ? json(200, value()) : json(STATUS[result.failure], { error: result.failure }));

// Letters that show as nothing or turn the text round them about, and the halves of a letter, which the
// database refuses. A new line is kept where there can be one. The joiners inside an emoji stay, so a text with nothing
// else in it is no text.
const UNSEEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]|\p{Surrogate}/gu;
const typed = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((text) => text.replace(/\r\n?/g, '\n').replace(UNSEEN, '').trim())
    .transform((text) => (showsSomething(text) ? text : ''));

const keyed = z.strictObject({ key: z.string().max(200) });
const answerShape = z
  .strictObject({
    key: z.string().max(200),
    copy: z.number().int().positive().max(2_147_483_647),
    name: typed(ANSWER_NAME_MAX)
      .transform((name) => name.replace(/\s+/g, ' '))
      .pipe(z.string().min(1).max(ANSWER_NAME_MAX)),
    verdict: z.enum(['ok', 'change']),
    comment: typed(ANSWER_COMMENT_MAX).pipe(z.string().max(ANSWER_COMMENT_MAX)).optional(),
  })
  .refine((a) => a.verdict !== 'change' || !!a.comment);

/** POST `{ key }`: 200 `{ workspace, question, copy }`, or 404 `ended`. */
export const handleSharedRead = (req: Request, deps: () => SharedDeps): Promise<Response> =>
  handle(req, keyed, async ({ key }) => {
    const result = await readShared(deps(), key);
    return answered(result, () => (result.ok ? result.link : null));
  });

/** POST `{ key }`: 200 `{ url, copy }`, 404 `ended`, or 409 `unavailable`. */
export const handleSharedOpen = (req: Request, deps: () => SharedDeps): Promise<Response> =>
  handle(req, keyed, async ({ key }) => {
    const result = await openShared(deps(), key);
    return answered(result, () => (result.ok ? { url: result.url, copy: result.copy } : null));
  });

/** POST `{ key, copy, name, verdict, comment? }`: 200, 404 `ended`, or 409 `changed` or `full`. */
export const handleSharedAnswer = (req: Request, deps: () => SharedDeps): Promise<Response> =>
  handle(req, answerShape, async (input) => answered(await answerShared(deps(), input), () => ({ answered: true })));
