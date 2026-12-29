import { isSingleton } from '@litljomi/cms-schema';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { tenantMetadata } from '@/editor/page-title';
import { TAKEN_PARAM } from '@/editor/replaced';
import { RESTORED_PARAM } from '@/editor/revisions';
import { structureLabel } from '@/editor/structure';
import { entryEditor, loadEntry, previewTitle, storedData } from '@/editor/server/entry-page';
import { requireUserId } from '@/lib/auth/session';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getModule, getType } from '@/modules/registry';

type Props = {
  /** `entry`: the entry's slug or id (editor/entry-url.ts). */
  params: Promise<{ tenant: string; type: string; entry: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

/** A read started beside others and awaited later: until then its failure is not unhandled. */
const started = <T,>(promise: Promise<T>): Promise<T> => {
  promise.catch(() => undefined);
  return promise;
};

// The browser title names the entry as the page's heading does: a singleton by its place in the
// navigation, any other entry by its title. The entry is the page's own read (`loadEntry`, once
// per request), started beside the tenant lookup.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tenant, type: typeName, entry: key } = await params;
  const entry = started(loadEntry(tenant, typeName, key));
  return tenantMetadata(tenant, async (resolved) => {
    const type = getType(resolved.slug, typeName);
    const loaded = type ? await entry : null;
    if (!type || !loaded) return null;
    const manifest = getModule(resolved.slug)!;
    if (isSingleton(manifest, type.name)) return structureLabel(manifest.structure, type.name) ?? type.label;
    return previewTitle(type, storedData(loaded.entry));
  });
}

// One entry's form, at its slug or its id (editor/entry-url.ts). The entry is read under the
// editor's session and held to the tenant and type of the URL: a row of another tenant or type is
// simply not found. Past this point only the entry's id is used.
//
// The tenant lookup, Auth's check of the editor and the entry's read (for
// an id) or its slug's lookup are independent,
// so they start together; they are then looked at in the order they used to run in, so what the
// page answers is unchanged: an unknown tenant or type is 404 and an inactive tenant renders
// nothing whatever the others say, then a signed-out editor goes to /login, then a missing entry
// is 404. The editor itself is editor/server/entry-page.tsx, shared with a singleton type's page.
export default async function EntryPage({ params, searchParams }: Props) {
  const { tenant: slug, type: typeName, entry: key } = await params;
  const client = await createEditorClient();
  const tenantRead = started(currentTenant(slug));
  // The form keeps unsaved changes under this user and names them in every save (M2-17).
  const userRead = started(requireUserId(client));
  const entryRead = started(loadEntry(slug, typeName, key));
  const tenant = await tenantRead;
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const type = getType(tenant.slug, typeName);
  if (!type) notFound();
  const userId = await userRead;
  const loaded = await entryRead;
  if (!loaded) notFound();
  const query = await searchParams;
  return entryEditor({ tenant, type, client, userId, loaded, restored: query?.[RESTORED_PARAM], taken: query?.[TAKEN_PARAM] });
}
