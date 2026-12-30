import 'server-only';
import { z } from 'zod';
import { canonicalUuid } from '@litljomi/rich-text';
import { featureEnabled } from '@/editor/server/feature-switch';
import { readShareCard } from './share-card-read';
import { MINT_STATUS, mintPreviewToken, type MintDeps } from './token';

/**
 * „Svona birtist færslan“ (ST-01; architecture §7.5). The editor's preview token is the authorization, as for
 * „Forskoða“; the server then opens the address it names and reads what the site shows of the entry
 * (share-card-read.ts). The token never leaves the server here. Behind the switch `share_card`, asked with the
 * editor's own session before a token is made.
 */

export type ShareCardDeps = MintDeps & {
  /** The Supabase origin: a shared picture may be a signed file of the preview's. */
  storageOrigin: string;
};

const body = z.strictObject({ entryId: canonicalUuid });

const json = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' } });

/**
 * POST /api/share-card with `{ entryId }`. 200 `{ card }` (editor/share-card.ts); the preview token route's own
 * refusals, with their statuses; 409 `feature_off`; 502 `page_unread` when the site's page could not be read.
 * Guarded against cross-site requests as that route is.
 */
export async function handleShareCardRequest(req: Request, deps: () => Promise<ShareCardDeps>): Promise<Response> {
  const origin = req.headers.get('origin');
  if (origin !== null && origin !== new URL(req.url).origin) return json(403, { error: 'forbidden' });
  if (!/^application\/json(\s*;|$)/i.test(req.headers.get('content-type') ?? '')) return json(400, { error: 'bad_request' });
  let input: unknown;
  try {
    input = await req.json();
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const parsed = body.safeParse(input);
  if (!parsed.success) return json(400, { error: 'bad_request' });
  const { entryId } = parsed.data;
  try {
    const given = await deps();
    // The switch is the entry's tenant's, which the editor's session reads under RLS. Where it reads no entry, the
    // token's own check says why, and nothing is opened.
    const entry = await given.editor.schema('api').from('entry_list').select('tenant_id').eq('id', entryId).maybeSingle();
    const tenantId = (entry.data as { tenant_id: string } | null)?.tenant_id;
    if (tenantId !== undefined && !(await featureEnabled(given.editor, 'share_card', tenantId))) return json(409, { error: 'feature_off' });
    const minted = await mintPreviewToken(given, { entryId });
    if (!minted.ok) return json(MINT_STATUS[minted.failure], { error: minted.failure, ...(minted.fields && { fields: minted.fields }) });
    if (tenantId === undefined) return json(404, { error: 'not_found' });
    const card = await readShareCard(minted.url, { storageOrigin: given.storageOrigin });
    return card ? json(200, { card }) : json(502, { error: 'page_unread' });
  } catch {
    // No message: an error here could name the address, which holds the token.
    console.error('[cms-share-card] failed');
    return json(500, { error: 'error' });
  }
}
