import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AltSession } from '@/editor/media/AltSession';
import { tenantMetadata } from '@/editor/page-title';
import { loadAltRound } from '@/editor/server/alt-round';
import { t } from '@/i18n/is';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { TopBar } from '@/ui/TopBar';

type Props = { params: Promise<{ tenant: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return tenantMetadata((await params).tenant, () => t.library.alts.title);
}

// The alt-text session (MD-01; decision 116). The first ten images are read here, with the editor's session
// and for the tenant of the URL; the rest of the session is the client component's. Rendering never writes.
// `alt` is a static segment beside [assetId], which takes a UUID only.
export default async function AltPage({ params }: Props) {
  const { tenant: slug } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const round = await loadAltRound(await createEditorClient(), tenant);
  return (
    <>
      <TopBar title={tenant.name} />
      <main className="page page-alts">
        <AltSession tenantId={tenant.id} tenantSlug={tenant.slug} libraryHref={`/t/${encodeURIComponent(tenant.slug)}/assets`} initial={round} />
      </main>
    </>
  );
}
