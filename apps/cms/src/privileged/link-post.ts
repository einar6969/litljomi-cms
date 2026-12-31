import 'server-only';
import { z } from 'zod';
import { LINK_KEY, showsSomething } from '@/lib/link';
import { WorkerRpcError } from './worker/rpc';

/**
 * One POST of a page that somebody without an account has open by a link (architecture §7.5, §8.1): a
 * shared preview's (./preview/shared.ts) and a photo request's (./inbox/sender.ts). The link's key, in the
 * body, is the authorization, and the only one: no session is needed, read or looked at.
 */

const HEADERS = {
  'content-type': 'application/json',
  'cache-control': 'private, no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
};

export const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: HEADERS });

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
 * Only from the page itself: the `Origin` is there and is the route's own, and the body is JSON, so a form
 * on another site sends nothing here. A key of another shape than ours is one there is no link for, and
 * gets that answer, `ended`. `log` opens the line of a failure.
 */
export async function handleLinkPost<T extends { key: string }>(
  req: Request,
  { shape, ended, log }: { shape: z.ZodType<T>; ended: () => Response; log: string },
  act: (input: T) => Promise<Response>,
): Promise<Response> {
  if (req.headers.get('origin') !== new URL(req.url).origin) return json(403, { error: 'forbidden' });
  if (!/^application\/json(\s*;|$)/i.test(req.headers.get('content-type') ?? '')) return json(400, { error: 'bad_request' });
  try {
    const parsed = shape.safeParse(await readJson(req));
    if (!parsed.success) return json(400, { error: 'bad_request' });
    if (!LINK_KEY.test(parsed.data.key)) return ended();
    return await act(parsed.data);
  } catch (error) {
    // Where it failed and the database's code. Not its message, which could quote what somebody typed.
    console.error(`[${log}] failed`, error instanceof WorkerRpcError ? `${error.fn} ${error.failureCode}` : error instanceof Error ? error.name : 'unknown error');
    return json(500, { error: 'error' });
  }
}

// Letters that show as nothing or turn the text round them about, and the halves of a letter, which the
// database refuses. A new line is kept where there can be one. The joiners inside an emoji stay, so a text with nothing
// else in it is no text.
const UNSEEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]|\p{Surrogate}/gu;
/** What somebody typed, without those; empty when nothing is left that shows. */
export const typedText = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((text) => text.replace(/\r\n?/g, '\n').replace(UNSEEN, '').trim())
    .transform((text) => (showsSomething(text) ? text : ''));
