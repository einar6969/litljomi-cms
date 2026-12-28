import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { assetIdShape } from '@/editor/media/asset-metadata';
import { AssetDetail } from '@/editor/media/AssetDetail';
import { NOT_FOUND, tenantMetadata } from '@/editor/page-title';
import { featureEnabled } from '@/editor/server/feature-switch';
import { assetUse, loadLibraryFile } from '@/editor/server/library';
import { t } from '@/i18n/is';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getType } from '@/modules/registry';
import { Icon } from '@/ui/Icon';
import { PageHeader } from '@/ui/PageHeader';
import { TopBar } from '@/ui/TopBar';

type Props = { params: Promise<{ tenant: string; assetId: string }> };

/** The file, read once per request for the page and its title. */
const loadFile = cache(async (tenantId: string, assetId: string) => loadLibraryFile(await createEditorClient(), tenantId, assetId));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tenant, assetId } = await params;
  if (!assetIdShape.safeParse(assetId).success) return NOT_FOUND;
  return tenantMetadata(tenant, async (resolved) => (await loadFile(resolved.id, assetId))?.file.filename ?? null);
}

// One asset's own page (spec §5.6), linked from the image field: the library's detail panel
// (docs-1.0:docs/plans/media-library.md section 6.1) on a page of its own. The asset is read from
// api.asset_list under the editor's session, filtered to the tenant of the URL: an asset of another
// tenant, one in the trash, or a malformed id is simply not found. The file is shown by its
// thumbnail through a short-lived signed URL; for a file without one the page signs nothing and
// the detail asks for the preview, which makes the thumbnail (asset-actions.ts). Rendering never
// writes.
export default async function AssetPage({ params }: Props) {
  const { tenant: slug, assetId } = await params;
  if (!assetIdShape.safeParse(assetId).success) notFound();
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  // The note under the file, and the line after a save (stage 6), follow the tenant's automatic
  // releases; the undo its switch. Both switches fail closed (off).
  const client = await createEditorClient();
  const [detail, autoReleases, undo] = await Promise.all([
    loadFile(tenant.id, assetId),
    featureEnabled(client, 'shared_releases', tenant.id),
    featureEnabled(client, 'asset_undo', tenant.id),
  ]);
  if (!detail) notFound();
  const libraryPath = `/t/${encodeURIComponent(tenant.slug)}/assets`;
  return (
    <>
      <TopBar title={tenant.name} />
      <main className="page lib-solo">
        <PageHeader
          title={t.asset.title}
          back={
            <Link href={libraryPath} className="back">
              <Icon name="chevronLeft" />
              {t.library.detail.back}
            </Link>
          }
        />
        <AssetDetail
          file={detail.file}
          url={detail.url}
          usage={detail.usage.map((row) => assetUse(row, tenant.slug, (type) => getType(tenant.slug, type)?.label, detail.proof, autoReleases ? detail.publication : undefined))}
          originalHref={`${libraryPath}/${detail.file.id}/original`}
          trash={{ tenantSlug: tenant.slug, libraryHref: libraryPath }}
          autoReleases={autoReleases}
          tenantId={tenant.id}
          publication={detail.publication}
          undo={undo}
        />
      </main>
    </>
  );
}
