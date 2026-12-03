import { isSingleton, type ContentType } from '@litljomi/cms-schema';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { entryRowId } from '@/editor/entry-url';
import { describeFields } from '@/editor/form/descriptors';
import { EntryForm } from '@/editor/form/EntryForm';
import { OutdatedDraft } from '@/editor/form/OutdatedDraft';
import { TrashedEntry } from '@/editor/form/TrashedEntry';
import { tenantMetadata } from '@/editor/page-title';
import { RESTORED_PARAM } from '@/editor/revisions';
import { structureLabel } from '@/editor/structure';
import { readEntryDetail, readPublicationStatus } from '@/editor/server/entry-detail';
import { resolveEntryKey } from '@/editor/server/entry-ref';
import { loadRevisionHistory } from '@/editor/server/restore-revision';
import { t } from '@/i18n/is';
import { requireUserId } from '@/lib/auth/session';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getModule, getType } from '@/modules/registry';
import { Icon } from '@/ui/Icon';
import { TopBar, type Crumb } from '@/ui/TopBar';
import { LinkPending } from '@/ui/LinkPending';

type Props = {
  /** `entry`: the entry's slug or id (editor/entry-url.ts). */
  params: Promise<{ tenant: string; type: string; entry: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The entry a URL key names (its slug or id) and its draft, read once per request for the page and
 * its title, under the editor's session and held to the tenant and type of the URL. `id` is the
 * entry's own id, which everything past the URL uses. Null when the key names no such entry.
 */
const loadEntry = cache(async (tenantId: string, type: string, key: string) => {
  const client = await createEditorClient();
  const id = await resolveEntryKey(client, tenantId, type, key);
  if (id === null) return null;
  const { data: entry, error } = await readEntryDetail(client, id, tenantId);
  if (error) throw new Error(`entry_detail_by_id: ${error.code}`);
  return entry?.type === type ? { id, entry } : null;
});

/** An entry's name in the editor: its preview title, or "Án titils". */
const previewTitle = (type: ContentType, stored: Record<string, unknown>): string => {
  const value = stored[type.preview.title];
  return typeof value === 'string' && value !== '' ? value : t.entries.untitled;
};

// The browser title names the entry as the page's crumbs do: a singleton by its place in the
// navigation, any other entry by its title.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tenant, type: typeName, entry: key } = await params;
  return tenantMetadata(tenant, async (resolved) => {
    const type = getType(resolved.slug, typeName);
    const loaded = type ? await loadEntry(resolved.id, type.name, key) : null;
    if (!type || !loaded) return null;
    const { entry } = loaded;
    const manifest = getModule(resolved.slug)!;
    if (isSingleton(manifest, type.name)) return structureLabel(manifest.structure, type.name) ?? type.label;
    return previewTitle(type, isObject(entry.data) ? entry.data : {});
  });
}

// One entry's form, at its slug or its id (editor/entry-url.ts). The entry is read under the
// editor's session and held to the tenant and type of the URL: a row of another tenant or type is
// simply not found. Past this point only the entry's id is used.
export default async function EntryPage({ params, searchParams }: Props) {
  const { tenant: slug, type: typeName, entry: key } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const type = getType(tenant.slug, typeName);
  if (!type) notFound();
  const client = await createEditorClient();
  // The form keeps unsaved changes under this user and names them in every save (M2-17).
  const userId = await requireUserId(client);
  const loaded = await loadEntry(tenant.id, type.name, key);
  if (!loaded) notFound();
  const { id: entryId, entry } = loaded;
  // H2: an entry in the trash (an old link) shows no form and no publishing, only „Endurheimta".
  const trashed = entry.status === 'archived';
  // M2-16: the published revisions, for the history and restore. Not read for an outdated draft,
  // which shows no form until it is updated, nor for one in the trash.
  const outdated = entry.schema_version < type.version;
  const [revisions, initialStatus] = outdated || trashed
    ? [[], undefined]
    : await Promise.all([loadRevisionHistory(client, tenant.id, entryId), readPublicationStatus(client, entryId)]);
  const restored = (await searchParams)?.[RESTORED_PARAM] === '1';
  const published = entry.status === 'published' || entry.status === 'changed';
  const fields = describeFields(type);
  const fieldLabels = Object.fromEntries(fields.map((f) => [f.key, f.label]));
  // A singleton has no list to go back to: its type's page would open this entry again.
  const manifest = getModule(tenant.slug)!;
  const singleton = isSingleton(manifest, type.name);
  const tenantPath = `/t/${encodeURIComponent(tenant.slug)}`;
  const listLabel = structureLabel(manifest.structure, type.name) ?? type.label;
  const stored = isObject(entry.data) ? entry.data : {};
  const title = previewTitle(type, stored);
  // Back to the list at this entry's row (#e-<id>, ReturnMark); a singleton goes home.
  const backTo = singleton ? tenantPath : `${tenantPath}/${encodeURIComponent(type.name)}#${entryRowId(entryId)}`;
  const backName = singleton ? t.entries.backHome : t.entries.back;
  const crumbs: Crumb[] = singleton
    ? [{ label: tenant.name, href: tenantPath, name: backName }, { label: listLabel }]
    : [{ label: tenant.name, href: tenantPath }, { label: listLabel, href: backTo, name: backName }, { label: title }];
  const back = (
    <Link href={backTo} className="back">
      <Icon name="chevronLeft" />
      {backName}
      <LinkPending />
    </Link>
  );
  return (
    <>
      <TopBar title={tenant.name} crumbs={crumbs} saves={!outdated && !trashed} />
      <main className="page">
        {outdated || trashed ? (
          <div className="ed-head">
            {back}
            {trashed ? <p className="ed-kicker">{type.label}</p> : null}
            <h1>{trashed ? title : type.label}</h1>
          </div>
        ) : null}
        {trashed ? (
          <TrashedEntry entryId={entryId} />
        ) : outdated ? (
          // §5.3, M2-14: a draft written at an older version is updated before it can be edited.
          <OutdatedDraft entryId={entryId} version={entry.draft_version} published={published} fieldLabels={fieldLabels} />
        ) : (
          <EntryForm
            tenant={{ id: tenant.id, slug: tenant.slug }}
            userId={userId}
            entryId={entryId}
            fields={fields}
            titleKey={type.preview.title}
            initialData={stored}
            initialVersion={entry.draft_version}
            published={published}
            publishedVersion={entry.published_draft_version ?? null}
            sameAsPublished={entry.status === 'published' && entry.draft_version !== entry.published_draft_version}
            trashable={!singleton}
            revisions={revisions}
            restored={restored}
            initialStatus={initialStatus}
            heading={singleton ? { back, fixed: type.label } : { back, kicker: type.label }}
          />
        )}
      </main>
    </>
  );
}
