'use server';

import { z } from 'zod';
import { assetIdShape } from '@/editor/media/asset-metadata';
import { REPLACE_AT_ONCE, type Replaced, type ReplacePlan } from '@/editor/media/replace';
import { inTenant, type TenantFailure } from '@/editor/server/in-tenant';
import { loadReplacePlan, mayReplace, replaceFile } from '@/editor/server/replace-file';

// „Skipta um skrá“ (MD-02). Endpoints any signed-in user can call with any arguments: each validates them,
// uses only the editor's own session and lets RLS and the `api` functions decide. Only drafts are changed.

const slugShape = z.string().max(100);

/** The two files and the entries a replacement would change: what the dialog shows before anything is. */
export async function replacePlanAction(tenantSlug: string, from: string, to: string): Promise<{ ok: true; plan: ReplacePlan } | TenantFailure> {
  const args = z.strictObject({ slug: slugShape, from: assetIdShape, to: assetIdShape }).safeParse({ slug: tenantSlug, from, to });
  if (!args.success) return { ok: false, code: 'invalid' };
  return inTenant(args.data.slug, null, async (client, tenant) => {
    const plan = await loadReplacePlan(client, tenant, args.data.from, args.data.to);
    return plan === null ? ({ ok: false, code: 'invalid' } as const) : ({ ok: true, plan } as const);
  });
}

const replaceArgs = z.strictObject({ slug: slugShape, from: assetIdShape, to: assetIdShape, ids: z.array(assetIdShape).min(1).max(REPLACE_AT_ONCE) });

/** Puts one file in another's place in the drafts of the entries named (`replaceFile`), and says what became of each. */
export async function replaceFileAction(tenantSlug: string, from: string, to: string, entryIds: string[]): Promise<{ ok: true; replaced: Replaced } | TenantFailure> {
  const args = replaceArgs.safeParse({ slug: tenantSlug, from, to, ids: entryIds });
  if (!args.success) return { ok: false, code: 'invalid' };
  return inTenant(args.data.slug, null, async (client, tenant) => {
    if (!(await mayReplace(client, tenant.id, args.data.from, args.data.to))) return { ok: false, code: 'invalid' } as const;
    return { ok: true, replaced: await replaceFile(client, tenant, args.data.from, args.data.to, [...new Set(args.data.ids)]) } as const;
  });
}
