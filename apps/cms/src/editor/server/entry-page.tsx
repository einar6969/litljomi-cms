import 'server-only';
import { randomUUID } from 'node:crypto';
import { hasOwnPage, imageFieldPath, introducedBy, isSingleton, workspaceOf, type ContentType, type ImageFrame, type ModuleManifest, type StructureIntro } from '@litljomi/cms-schema';
import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';
import { cache, type ReactElement } from 'react';
import { entryRowId, isEntryId } from '@/editor/entry-url';
import { describeFields, formSections } from '@/editor/form/descriptors';
import { titleInHeading } from '@/editor/form/title-in-heading';
import { CurrentEntryForm } from '@/editor/form/CurrentEntryForm';
import { NewEntryForm } from '@/editor/form/NewEntryForm';
import type { FormShortcut } from '@/editor/form/ImageShortcut';
import { imageAnchor } from '@/editor/form/lists/image-anchor';
import { OutdatedDraft } from '@/editor/form/OutdatedDraft';
import { gapsOf } from '@/editor/publish/gaps';
import { IntroNotOpen, StartIntro } from '@/editor/form/StartIntro';
import { TrashedEntry } from '@/editor/form/TrashedEntry';
import type { HistoryPage } from '@/editor/history';
import type { Names, People } from '@/editor/people';
import { readReplaced } from '@/editor/replaced';
import { readHistory } from '@/editor/revisions';
import { structureLabel } from '@/editor/structure';
import { withStatuses, WORKSPACE_COLUMNS, type Workspace, type WorkspaceRow } from '@/editor/workspace';
import { t } from '@/i18n/is';
import { entryName } from '@/lib/page-title';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import { currentTenant, isActive, type MyTenant } from '@/lib/tenant';
import { getModule, getType } from '@/modules/registry';
import { Icon } from '@/ui/Icon';
import { LinkPending } from '@/ui/LinkPending';
import { PageHeader } from '@/ui/PageHeader';
import { TopBar } from '@/ui/TopBar';
import { reviewLine } from './review-line';
import { readOpenChecks } from './copy-checks';
import { readEntryRow, readPublicationStatus, type EntryDetail } from './entry-detail';
import { readNotes } from './people';
import { readSchedules } from './schedule';
import { readShared, sharesPreview } from './shared-preview';
import { readEntryUses } from './entry-uses';
import { featureEnabled } from './feature-switch';
import { isAddress } from '@/editor/address';
import { addressOf, mayChooseAddress } from './chosen-address';
import { entrySiteLink, linkableTypes, readSiteBase } from './site-link';
import { pagesBeside, placedBy } from './preview-pages';
import { findLiveBySlug, resolveEntryKey } from './entry-ref';

// An entry's editor, for the two addresses that show it: the entry's own
// (`/t/<tenant>/<type>/<key>`) and, for a singleton type, the type's (`/t/<tenant>/<type>`). Both
// pages read the entry with `loadEntry` and render it with `entryEditor`, so there is one
// implementation of each.

export type LoadedEntry = { id: string; entry: EntryDetail };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** An entry's stored draft data as an object: anything else reads as empty. */
export const storedData = (entry: EntryDetail): Record<string, unknown> => (isObject(entry.data) ? entry.data : {});

/** An entry's name in the editor: its preview title, or "Án titils". */
export const previewTitle = (type: ContentType, stored: Record<string, unknown>): string => entryName(stored[type.preview.title]);

/**
 * The entry a URL names and its draft, read once per request for the page and its title, under the
 * editor's session. The arguments are the URL's own segments (the tenant's slug, the type's name,
 * and the entry's slug or id), so the read can start before the tenant is known: when the key is
 * an id, `api.entry_detail_by_id` starts at once, beside the tenant lookup, and RLS alone decides
 * what it returns. The result is then held to the URL: it is the entry only if the tenant is one
 * the editor is a member of and active, the type is in its module, and the row's `tenant_id` and
 * `type` are those. Anything else is null, the row discarded unread. A slug's lookup starts at once
 * as well, across the editor's tenants, and only the row of the URL's tenant is used. `id` is the entry's own id, which everything past the URL uses.
 * A database error is thrown, never read as "not found"; an error of the early read is thrown only
 * where the read would have been made anyway.
 */
export const loadEntry = cache(async (tenantSlug: string, typeName: string, key: string): Promise<LoadedEntry | null> => {
  const client = await createEditorClient();
  const early = isEntryId(key) ? readEntryRow(client, key) : null;
  // A slug: its lookup starts beside the tenant's too, by type and slug under RLS (findLiveBySlug).
  const earlySlug = early ? null : findLiveBySlug(client, typeName, key);
  // Awaited only below: until then a failure must not count as unhandled.
  early?.catch(() => undefined);
  earlySlug?.catch(() => undefined);
  const tenant = await currentTenant(tenantSlug);
  if (!tenant || !isActive(tenant)) return null;
  const type = getType(tenant.slug, typeName);
  if (!type) return null;
  let id: string | null = early ? key : null;
  if (earlySlug) {
    // Only the row of the URL's tenant counts. With none (an old link to an entry now in the trash,
    // or an answer cut short), the lookup by tenant decides, as it always has.
    const found = (await earlySlug)?.filter((row) => row.tenant_id === tenant.id) ?? [];
    id = found.length === 1 ? found[0]!.id : await resolveEntryKey(client, tenant.id, type.name, key);
  }
  if (id === null) return null;
  const { data: entry, error } = await (early ?? readEntryRow(client, id));
  if (error) throw new Error(`entry_detail_by_id: ${error.code}`);
  return entry?.tenant_id === tenant.id && entry.type === type.name ? { id, entry } : null;
});

type EditorProps = {
  /** The tenant the page resolved (`currentTenant`), active. */
  tenant: MyTenant;
  /** The type the page found in the tenant's module. */
  type: ContentType;
  /** The editor's own client, for the entry's history and publishing state. */
  client: SupabaseClient;
  /** The signed-in editor, as Supabase Auth verified them for this request (`requireUserId`). */
  userId: string;
  /** The entry, from `loadEntry` for this tenant and type. */
  loaded: LoadedEntry;
  /** What the address says was restored (`RESTORED_PARAM`), as it stands there: a version's id after a restore. */
  restored: unknown;
  /** The same for a replaced draft that was taken back (`TAKEN_PARAM`): the copy's id. */
  taken?: unknown;
  /** The names of the tenant's people, on their way (`namesOf`): the form shows without them. */
  names?: Promise<Names>;
};

/** The names a page has started to read, for its form. A read that fails says so to the form, and to nobody else. */
export const namesOf = (read: Promise<People>): Promise<Names> =>
  read.then(
    // It goes to the browser, so nothing goes along that the form doesn't show.
    (people) => (people.ok ? { ok: true, you: people.you, people: people.people } : { ok: false }),
    (error: unknown) => {
      console.error('[editor] the names of the people could not be read:', error instanceof Error ? error.message : 'unknown error');
      return { ok: false };
    },
  );

/**
 * „Svona birtist færslan“ (ST-01), offered where the site shows entries of the type and the switch `share_card` is
 * on; null otherwise. `ownPage`: the entry has a page of its own (its `path`) or is one, as a home page is (the
 * module's `ownPage`; architecture §3.2).
 */
const cardOffered = async (client: EditorProps['client'], tenant: EditorProps['tenant'], type: EditorProps['type']): Promise<{ ownPage: boolean } | null> => {
  const { site } = getModule(tenant.slug)!;
  if (!Object.hasOwn(site, type.name) || !(await featureEnabled(client, 'share_card', tenant.id))) return null;
  return { ownPage: hasOwnPage(site[type.name]!) };
};

/**
 * What an entry's form needs wherever it is shown: the draft, its history, its publishing state, and
 * whether the tenant's automatic releases are on (the switch `shared_releases`, asked once with the
 * form; off when it can't be read), which an image's panel words its focal point by, and whether
 * „Reyna aftur“ may send again (the switch `send_again`, the same way). `askUses`: the entries that
 * refer to this one too (ST-06), and its notes; an introduction shows neither, so it doesn't ask.
 */
async function readForm({ tenant, type, client, userId, loaded, restored, taken, names }: EditorProps, askUses = true) {
  const { id: entryId, entry } = loaded;
  const [history, initialStatus, siteBase, autoReleases, sendAgain, schedules, publishLater, shareCard, initialSchedules, replaced, copyChecks, uses, previewPages, notes, sharing] = await Promise.all([
    readHistory(client, tenant.id, entryId),
    readPublicationStatus(client, tenant.id, entryId),
    readSiteBase(client, tenant.id),
    featureEnabled(client, 'shared_releases', tenant.id),
    featureEnabled(client, 'send_again', tenant.id),
    featureEnabled(client, 'scheduled_withdrawal', tenant.id),
    featureEnabled(client, 'scheduled_publishing', tenant.id),
    cardOffered(client, tenant, type),
    readSchedules(client, tenant.id, entryId),
    // A read that fails takes nothing from the form: the history asks again as it opens.
    readReplaced(client, tenant.id, entryId).catch((error: unknown) => {
      console.error('[editor] the replaced drafts could not be read:', error instanceof Error ? error.message : 'unknown error');
      return [];
    }),
    // A copy's places to look over (WR-10): a read that fails says nothing of them here, and the publish asks.
    readOpenChecks(client, { tenantId: tenant.id, tenantSlug: tenant.slug, entryId, type }, storedData(entry)).catch((error: unknown) => {
      console.error('[editor] the checks of a copied entry could not be read:', error instanceof Error ? error.message : 'unknown error');
      return [];
    }),
    askUses ? readEntryUses(client, tenant.slug, entryId) : undefined,
    pagesBeside(client, tenant, type, { id: entryId, slug: entry.slug ?? null, data: entry.data }),
    // A read that fails is said in the notes' own place (F9).
    askUses ? readNotes(client, tenant.id, [entryId]) : undefined,
    // „Deila forskoðun“ is an entry's own; an introduction offers none.
    askUses ? readShared(client, tenant.id, entryId) : { offered: false, shared: undefined },
  ]);
  const published = entry.status === 'published' || entry.status === 'changed';
  return {
    tenant: { id: tenant.id, slug: tenant.slug, autoReleases, sendAgain, schedules, publishLater, sharesPreview: sharing.offered, shareCard },
    initialSchedules,
    initialShared: sharing.shared,
    userId,
    entryId,
    // With the types a link in a text may lead to: those with a page of their own on the site.
    fields: describeFields(type, (name) => getType(tenant.slug, name)?.preview.media !== undefined, linkableTypes(tenant.slug)),
    // The type's version now: a save from this form names it, so one left open across a change of the type is refused.
    schemaVersion: type.version,
    titleKey: type.preview.title,
    initialData: storedData(entry),
    initialVersion: entry.draft_version,
    // What the publish validator has against the draft as this page read it (WR-05): the readiness
    // line's first word, before any save of the form has answered. Null when it is not known.
    initialGaps: gapsOf(type, storedData(entry)),
    published,
    publishedVersion: entry.published_draft_version ?? null,
    sameAsPublished: entry.status === 'published' && entry.draft_version !== entry.published_draft_version,
    history,
    // Only one of the entry's own versions, by its own time: anything else in the address says nothing.
    restored: (typeof restored === 'string' && history?.items.find((item) => item.revision_id === restored)?.at) || null,
    replaced,
    copyChecks,
    // Only one of the entry's own that is still kept, by its own time.
    taken: (typeof taken === 'string' && replaced.find((copy) => copy.id === taken)?.saved_at) || null,
    initialStatus,
    uses,
    together: { notes, names },
    // „Opna á vef“ where the entry has no address of its own.
    siteHome: siteBase,
    previewPages: previewPages ?? undefined,
    placedBy: placedBy(tenant.slug, type),
    // The entry's own address on the site, by its slug now, whatever its status: „Afrita slóð“ offers
    // it while the entry is published and „Opna á vef“ when nothing waits; the form reads it again
    // after its first publish, which locks the slug.
    siteUrl: entrySiteLink(siteBase, tenant.slug, type.name, { id: entryId, slug: entry.slug ?? null }),
    // What it will be, where the module lets an editor choose it until the first publication, or where one was chosen while it did (decision 122.6).
    address: [addressOf(siteBase, tenant.slug, entryId, entry)].find(isAddress),
  };
}

/**
 * The single page that introduces a list, as the list's page shows it above the rows: the entry's own
 * form (the same saving, conflicts, history, preview and publishing as at its own address) in a
 * compact frame. Nothing is created by looking: without an entry it offers to start one. A read that
 * fails leaves the list as it is, with a way to the introduction's own page.
 */
export async function introEditor({ tenant, type, client, userId, intro, restored, taken }: Omit<EditorProps, 'loaded'> & { intro: StructureIntro }): Promise<ReactElement> {
  const href = `/t/${encodeURIComponent(tenant.slug)}/${encodeURIComponent(type.name)}`;
  try {
    const id = await liveSingletonId(client, tenant.id, type.name);
    const loaded = id === null ? null : await loadEntry(tenant.slug, type.name, id);
    // Only an entry marked a singleton is the page (as at its own address): else the action answers.
    if (!loaded || loaded.entry.status === 'archived' || loaded.entry.singleton !== true) return <StartIntro tenantSlug={tenant.slug} type={type.name} label={intro.label} />;
    if (loaded.entry.schema_version < type.version) return <IntroNotOpen label={intro.label} href={href} />;
    const form = await readForm({ tenant, type, client, userId, loaded, restored, taken }, false);
    return <CurrentEntryForm key={loaded.id} {...form} fixedHeading={intro.label} inline={{ publish: intro.publish }} />;
  } catch (error) {
    unstable_rethrow(error);
    console.error('[editor] the introduction could not be read:', error instanceof Error ? error.message : 'unknown error');
    return <IntroNotOpen label={intro.label} href={href} />;
  }
}

/**
 * The id of the one live entry of a singleton type, or null when it has none or several.
 * `api.entry_list` under the editor's session, by tenant, type and `archived_at is null`, as
 * `api.create_singleton_entry` finds it. The view does not say whether the entry is marked a
 * singleton; `api.entry_detail_by_id` does, and the page checks it there. A database error is
 * thrown with its code only.
 */
export async function liveSingletonId(client: SupabaseClient, tenantId: string, type: string): Promise<string | null> {
  const { data, error } = await client.from('entry_list').select('id').eq('tenant_id', tenantId).eq('type', type).is('archived_at', null).limit(2);
  if (error) throw new Error(`entry_list: ${error.code}`);
  const live = (data ?? []) as { id: string }[];
  return live.length === 1 ? live[0]!.id : null;
}

/**
 * The page of a new entry (WR-12; spec §5.5): the type's form with nothing in it, for a type that has a list.
 * Reading the page makes nothing. Its first save makes the entry with this page's own id as the key.
 * `another`: the address's own query (`anotherNewHref`), which tells one new entry from the next.
 */
export async function newEntryEditor({ tenant, type, client, userId, names, another }: Pick<EditorProps, 'tenant' | 'type' | 'client' | 'userId' | 'names'> & { another: string }): Promise<ReactElement> {
  const manifest = getModule(tenant.slug)!;
  const pageId = randomUUID();
  const [siteHome, autoReleases, sendAgain, schedules, publishLater, shares, shareCard, shortcuts, previewPages] = await Promise.all([
    readSiteBase(client, tenant.id),
    featureEnabled(client, 'shared_releases', tenant.id),
    featureEnabled(client, 'send_again', tenant.id),
    featureEnabled(client, 'scheduled_withdrawal', tenant.id),
    featureEnabled(client, 'scheduled_publishing', tenant.id),
    sharesPreview(client, tenant.id),
    cardOffered(client, tenant, type),
    readShortcuts(client, tenant, manifest, type),
    pagesBeside(client, tenant, type, { id: pageId, slug: null, data: {} }),
  ]);
  const fields = describeFields(type, (name) => getType(tenant.slug, name)?.preview.media !== undefined, linkableTypes(tenant.slug));
  const inHeading = titleInHeading(fields, type.preview.title, false);
  return (
    <main className="page page-ed page-entry">
      <NewEntryForm
        // Another new entry is another form; the same page read again is not.
        key={another}
        another={another}
        pageId={pageId}
        type={type.name}
        tenant={{ id: tenant.id, slug: tenant.slug, autoReleases, sendAgain, schedules, publishLater, sharesPreview: shares, shareCard }}
        userId={userId}
        fields={fields}
        schemaVersion={type.version}
        titleKey={type.preview.title}
        initialStatus={null}
        history={NO_HISTORY}
        trashable
        siteHome={siteHome}
        previewPages={previewPages ?? undefined}
        placedBy={placedBy(tenant.slug, type)}
        back={{ href: `/t/${encodeURIComponent(tenant.slug)}/${encodeURIComponent(type.name)}`, label: structureLabel(manifest.structure, type.name) ?? type.label, name: t.entries.back }}
        fixedHeading={inHeading ? undefined : type.label}
        sections={formSections(type, inHeading ? type.preview.title : '')}
        columns={type.columns}
        shortcuts={shortcuts}
        // Read once the entry is made (useAddress).
        address={mayChooseAddress(tenant.slug, type.name) ? null : undefined}
        together={{ names }}
      />
    </main>
  );
}

const NO_HISTORY: HistoryPage = { items: [], next: null, site: null, draft: null };

/**
 * One entry's page: the top bar and its form, or for an entry in the trash or a draft of an older
 * version, what is shown instead. Nothing here depends on the address it is shown at.
 */
export async function entryEditor({ tenant, type, client, userId, loaded, restored, taken, names }: EditorProps): Promise<ReactElement> {
  const { id: entryId, entry } = loaded;
  // H2: an entry in the trash (an old link) shows no form and no publishing, only „Endurheimta".
  const trashed = entry.status === 'archived';
  // The history (decision 111), which a restore starts from. Not read for an outdated draft,
  // which shows no form until it is updated, nor for one in the trash.
  const outdated = entry.schema_version < type.version;
  const manifest = getModule(tenant.slug)!;
  // A singleton has no list to go back to: its type's page shows this entry.
  const singleton = isSingleton(manifest, type.name);
  const tenantPath = `/t/${encodeURIComponent(tenant.slug)}`;
  const listLabel = structureLabel(manifest.structure, type.name) ?? type.label;
  const [form, workspace, shortcuts, review] = outdated || trashed
    ? [null, null, [], null]
    : await Promise.all([
        readForm({ tenant, type, client, userId, loaded, restored, taken, names }),
        readWorkspace(client, tenant, manifest, type.name),
        readShortcuts(client, tenant, manifest, type),
        // A type with a list has it over the list.
        singleton ? reviewLine(client, tenant, userId, type.name, listLabel, `${tenantPath}/${encodeURIComponent(type.name)}`) : null,
      ]);
  const published = entry.status === 'published' || entry.status === 'changed';
  const fields = describeFields(type, (name) => getType(tenant.slug, name)?.preview.media !== undefined);
  const fieldLabels = Object.fromEntries(fields.map((f) => [f.key, f.label]));
  const stored = storedData(entry);
  const title = previewTitle(type, stored);
  // Back to the list at this entry's row (#e-<id>, ReturnMark); a singleton goes home.
  // A page that introduces a list goes back to that list, where it is shown too.
  const list = introducedBy(manifest, type.name);
  const backTo = list ? `${tenantPath}/${encodeURIComponent(list.type)}` : singleton ? tenantPath : `${tenantPath}/${encodeURIComponent(type.name)}#${entryRowId(entryId)}`;
  const backName = singleton && !list ? t.entries.backHome : t.entries.back;
  const back = (
    <Link href={backTo} className="back">
      <Icon name="chevronLeft" />
      {backName}
      <LinkPending />
    </Link>
  );
  if (form) {
    const inHeading = titleInHeading(form.fields, type.preview.title, singleton);
    return (
      <>
        {singleton ? <TopBar title={tenant.name} /> : null}
        {/* data-entry: which entry this address shows; a singleton's type address does not carry the id. */}
        <main className={singleton ? 'page page-ed page-single' : 'page page-ed page-entry'} data-entry={entryId}>
          <CurrentEntryForm
            // One form per entry: an address that comes to show another entry starts a new form.
            key={entryId}
            {...form}
            trashable={!singleton}
            back={{ href: backTo, label: list ? list.label : singleton ? tenant.name : listLabel, name: backName, home: singleton && !list }}
            frame={singleton ? 'page' : 'entry'}
            fixedHeading={inHeading ? undefined : singleton ? listLabel : type.label}
            review={review}
            sections={formSections(type, inHeading ? type.preview.title : '')}
            columns={type.columns}
            workspace={workspace && { ...workspace, current: type.name }}
            shortcuts={shortcuts}
          />
        </main>
      </>
    );
  }
  return (
    <>
      <TopBar title={tenant.name} />
      {/* data-entry: which entry this address shows; a singleton's type address does not carry the id. */}
      <main className="page" data-entry={entryId}>
        <PageHeader title={trashed ? title : type.label} back={back} />
        {trashed ? (
          <TrashedEntry entryId={entryId} />
        ) : (
          // §5.3, M2-14: a draft written at an older version is updated before it can be edited.
          <OutdatedDraft entryId={entryId} version={entry.draft_version} published={published} fieldLabels={fieldLabels} />
        )}
      </main>
    </>
  );
}

/**
 * The workspace the type's page is a tab of, with the status of each page's entry, read with the
 * editor's session (RLS) as the entry list reads its own; null for a page that stands alone. When the
 * statuses can't be read the tabs are there all the same, and say nothing.
 */
async function readWorkspace(client: SupabaseClient, tenant: MyTenant, manifest: ModuleManifest, typeName: string): Promise<Workspace | null> {
  const workspace = workspaceOf(manifest, typeName);
  if (!workspace) return null;
  const { data } = await client.from('entry_list').select(WORKSPACE_COLUMNS).eq('tenant_id', tenant.id).in('type', workspace.items.map((item) => item.type)).is('archived_at', null);
  const pages = workspace.items.map(({ type, label, words }) => ({ type, label, words, href: `/t/${encodeURIComponent(tenant.slug)}/${encodeURIComponent(type)}`, entryId: null, status: null }));
  return { label: workspace.workspace, pages: withStatuses(pages, (data ?? []) as WorkspaceRow[]) };
}

/** The type's shortcuts, each with the image its field holds now, as a draft's reference (`api.draft_asset_refs`). */
async function readShortcuts(client: SupabaseClient, tenant: MyTenant, manifest: ModuleManifest, type: ContentType): Promise<FormShortcut[]> {
  return Promise.all(
    (type.shortcuts ?? []).map(async ({ after, type: to, field, label }) => {
      const target = getType(tenant.slug, to)!;
      const path = imageFieldPath(target, field);
      const { data } = await client.from('draft_asset_refs').select('asset_id').eq('tenant_id', tenant.id).eq('type', to).eq('path', path ?? '').limit(1);
      const frame = (target.fields as Record<string, { frames?: readonly ImageFrame[] }>)[field]?.frames?.[0];
      return {
        after,
        label,
        where: structureLabel(manifest.structure, to) ?? target.label,
        href: `/t/${encodeURIComponent(tenant.slug)}/${encodeURIComponent(to)}#${imageAnchor(field)}`,
        asset: ((data ?? []) as { asset_id: string }[])[0]?.asset_id ?? null,
        ratio: frame ? frame.width / frame.height : 4 / 3,
      };
    }),
  );
}
