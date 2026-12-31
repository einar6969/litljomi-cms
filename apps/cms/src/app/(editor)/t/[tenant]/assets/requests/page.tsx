import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { KeptPage } from '@/editor/KeptPage';
import { AskForPhotos } from '@/editor/media/requests/AskForPhotos';
import { PhotoRequests } from '@/editor/media/requests/PhotoRequests';
import { tenantMetadata } from '@/editor/page-title';
import { readPhotoRequests, readTrays } from '@/editor/server/photo-requests';
import { t } from '@/i18n/is';
import { currentUser } from '@/lib/auth/session';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { HelpLink } from '@/ui/HelpLink';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { TopBar } from '@/ui/TopBar';
import { Cloud } from '@/ui/Wordmark';

type Props = { params: Promise<{ tenant: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return tenantMetadata((await params).tenant, () => t.photoRequests.title);
}

// „Myndabeiðnir“ (MD-10; decision 120; architecture §8.1): the requests of a site and the photos that wait in each. Read
// with the editor's session and for the tenant of the URL; where the switch `photo_request` is off there is no such page.
// Rendering never writes and asks nothing of the bucket: the browser asks for each picture's address as it comes into
// view. `requests` is a static segment beside [assetId], which takes a UUID only.
export default async function PhotoRequestsPage({ params }: Props) {
  const { tenant: slug } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const client = await createEditorClient();
  const [{ id: userId }, { offered, requests }] = await Promise.all([currentUser(), readPhotoRequests(client, tenant.id)]);
  if (!offered || requests === undefined) notFound();
  const p = t.photoRequests;
  return (
    <>
      <TopBar title={tenant.name} />
      <main className="page">
        {/* After „back“, photos taken or declined since are not shown as waiting. */}
        <KeptPage stamp={randomUUID()} />
        <PageHeader
          title={p.title}
          back={
            <Link href={`/t/${encodeURIComponent(tenant.slug)}/assets`} className="back">
              <Icon name="chevronLeft" />
              {t.library.detail.back}
            </Link>
          }
          actions={<AskForPhotos tenantSlug={tenant.slug} userId={userId} variant="ink" />}
        >
          <p className="lede">
            {p.lede} <HelpLink topic="photo-requests" />
          </p>
        </PageHeader>
        {requests === 'unread' ? (
          <Notice tone="error">{p.notRead}</Notice>
        ) : requests.length === 0 ? (
          <div className="card empty">
            <Cloud />
            <p>
              <strong>{p.empty}</strong> {p.emptyBody}
            </p>
          </div>
        ) : (
          // Those with something to look at first.
          <PhotoRequests tenantSlug={tenant.slug} userId={userId} listed={await readTrays(client, tenant.id, [...requests].sort((a, b) => Number(b.waiting > 0) - Number(a.waiting > 0)))} now={new Date().toISOString()} />
        )}
      </main>
    </>
  );
}
