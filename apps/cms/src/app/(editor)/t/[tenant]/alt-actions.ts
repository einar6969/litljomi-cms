'use server';

import { z } from 'zod';
import { altLine, MAX_SKIPPED, ROUND_SIZE, type AltRound } from '@/editor/media/alt-round';
import { assetIdShape, MAX_ALT_LENGTH } from '@/editor/media/asset-metadata';
import { answerUse, type AltAnswer } from '@/editor/media/image-uses';
import type { SeveralEntry } from '@/editor/publish/several';
import { countWaitingAlts, loadAltRound } from '@/editor/server/alt-round';
import { altEntries, editDraft, type EditFailure } from '@/editor/server/draft-edits';
import { inTenant, type TenantFailure } from '@/editor/server/in-tenant';

// The alt-text session (MD-01; decision 116). Every export here is an endpoint any signed-in user can call
// with any arguments: each validates them, uses only the editor's own session and lets RLS and the `api`
// functions decide. An answer goes into the entry's draft and nowhere near the site: nothing here publishes.

type Failure = TenantFailure | { ok: false; code: Exclude<EditFailure, 'gone' | 'same'> };
/** The image can't be answered there; `waiting`: how many wait now, this one too if it has only moved, or null if unread. */
type Gone = { ok: false; code: 'gone'; waiting: number | null };

const slugShape = z.string().max(100);
const pathShape = z.string().min(3).max(2000).startsWith('$');
const useShape = z.strictObject({ entryId: assetIdShape, path: pathShape });

const roundArgs = z.strictObject({ slug: slugShape, skipped: z.array(useShape).max(MAX_SKIPPED) });

/** The next images without alt text, past the ones this session has skipped. */
export async function altRoundAction(tenantSlug: string, skipped: { entryId: string; path: string }[]): Promise<{ ok: true; round: AltRound } | TenantFailure> {
  const args = roundArgs.safeParse({ slug: tenantSlug, skipped });
  if (!args.success) return { ok: false, code: 'invalid' };
  return inTenant(args.data.slug, null, async (client, tenant) => ({ ok: true as const, round: await loadAltRound(client, tenant, args.data.skipped) }));
}

const answerArgs = z.strictObject({
  slug: slugShape,
  use: useShape.extend({ assetId: assetIdShape }),
  answer: z.union([z.strictObject({ alt: z.string().max(MAX_ALT_LENGTH).transform(altLine).pipe(z.string().min(1)) }), z.strictObject({ decorative: z.literal(true) })]),
});

/**
 * Writes what the editor says of one use into the entry's draft: a text, or that the image is decoration
 * there. Only where that image still stands unanswered (`answerUse`), so nobody's words are written over.
 * A text becomes the file's own alt text too, when the file has none (`api.fill_asset_alt`, decision 116.4);
 * that it could not be is no failure of the answer, which is saved.
 */
export async function answerAltAction(tenantSlug: string, use: { entryId: string; path: string; assetId: string }, answer: AltAnswer): Promise<{ ok: true } | Failure | Gone> {
  const args = answerArgs.safeParse({ slug: tenantSlug, use, answer });
  if (!args.success) return { ok: false, code: 'invalid' };
  const { slug, use: at, answer: said } = args.data;
  return inTenant(slug, null, async (client, tenant): Promise<{ ok: true } | Failure | Gone> => {
    const edited = await editDraft(client, at.entryId, tenant.id, (data) => answerUse(data, at.path, at.assetId, said));
    if (!edited.ok) {
      if (edited.code === 'gone') return { ok: false, code: 'gone', waiting: await countWaitingAlts(client, tenant).catch(() => null) };
      if (edited.code !== 'same') return { ok: false, code: edited.code };
    }
    if ('alt' in said) await client.rpc('fill_asset_alt', { p_asset_id: at.assetId, p_alt: said.alt }).then(undefined, () => undefined);
    return { ok: true } as const;
  });
}

const entriesArgs = z.strictObject({ slug: slugShape, ids: z.array(assetIdShape).min(1).max(ROUND_SIZE * 2) });

/** The entries whose alt texts were written, as they can be published now (`altEntries`). */
export async function altEntriesAction(tenantSlug: string, entryIds: string[]): Promise<{ ok: true; entries: SeveralEntry[] } | TenantFailure> {
  const args = entriesArgs.safeParse({ slug: tenantSlug, ids: entryIds });
  if (!args.success) return { ok: false, code: 'invalid' };
  return inTenant(args.data.slug, null, async (client, tenant) => ({ ok: true as const, entries: await altEntries(client, tenant.id, [...new Set(args.data.ids)]) }));
}
