import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { tenantMetadata } from '@/editor/page-title';
import { loadTrashThumbnails } from '@/editor/server/library';
import { TrashList, type TrashRow } from '@/editor/trash/TrashList';
import { deletedLine, purgeLine } from '@/editor/trash/words';
import { t } from '@/i18n/is';
import { requireUserId } from '@/lib/auth/session';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getType } from '@/modules/registry';
import { TopBar } from '@/ui/TopBar';
import { Cloud } from '@/ui/Wordmark';

type Props = { params: Promise<{ tenant: string }> };

/** The page lists at most this many items, newest first; older ones are deleted by then anyway. */
const MAX_ROWS = 500;

type ListRow = {
  kind: 'entry' | 'asset';
  id: string;
  type: string;
  title: string | null;
  trashed_at: string;
  trashed_by: string | null;
  purge_after: string;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return tenantMetadata((await params).tenant, () => t.trash.title);
}

// „Ruslakarfa" (H2, docs-1.0:docs/plans/2026-12-03-trash.md section 7): the tenant's deleted entries and
// files, newest first, read from api.trash_list under the editor's session (RLS) and filtered to
// the tenant of the URL, which is resolved through api.my_tenants. Each says when it was deleted,
// "af þér" when the reader deleted it (editors cannot see each other's addresses), and the days
// until the sweep deletes it for good. „Endurheimta" and „Eyða endanlega" are the list's
// (editor/trash/TrashList.tsx); the days and dates are written here, on the server, in Reykjavík's
// calendar. Rendering never writes. `trash` is a static segment beside [type], so no content type
// may be named "trash" (RESERVED_TYPE_NAMES).
export default async function TrashPage({ params }: Props) {
  const { tenant: slug } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const client = await createEditorClient();
  const userId = await requireUserId(client);
  const { data, error } = await client
    .from('trash_list')
    .select('kind, id, type, title, trashed_at, trashed_by, purge_after')
    .eq('tenant_id', tenant.id)
    .order('trashed_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(MAX_ROWS);
  if (error) throw new Error(`trash_list: ${error.code}`);
  const listed = (data ?? []) as ListRow[];
  const thumbs = await loadTrashThumbnails(
    client,
    tenant.id,
    listed.filter((r) => r.kind === 'asset').map((r) => r.id),
  );
  const now = new Date();
  const rows: TrashRow[] = listed.map((r) => {
    const file = r.kind === 'asset';
    const fileKind = file ? (r.type === 'image' ? 'image' : 'document') : null;
    const deleted = deletedLine(r.trashed_at, now);
    return {
      kind: r.kind,
      id: r.id,
      kindLabel: file ? (fileKind === 'image' ? t.trash.page.image : t.trash.page.document) : (getType(tenant.slug, r.type)?.label ?? r.type),
      fileKind,
      title: r.title?.trim() ? r.title : null,
      deleted: r.trashed_by === userId && deleted !== '' ? `${deleted} ${t.trash.page.byYou}` : deleted,
      purge: purgeLine(r.purge_after, now),
      thumbUrl: thumbs.get(r.id) ?? null,
    };
  });
  const tenantPath = `/t/${encodeURIComponent(tenant.slug)}`;
  return (
    <>
      <TopBar title={tenant.name} crumbs={[{ label: tenant.name, href: tenantPath }, { label: t.trash.title }]} />
      <main className="page">
        <div className="head">
          <div>
            <h1>{t.trash.title}</h1>
            {rows.length > 0 ? <p className="help">{t.trash.page.intro}</p> : null}
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="card empty" data-testid="trash-empty">
            <Cloud />
            <p>
              <strong>{t.trash.page.empty}</strong> {t.trash.page.emptyBody}
            </p>
          </div>
        ) : (
          <TrashList tenantSlug={tenant.slug} rows={rows} />
        )}
      </main>
    </>
  );
}
