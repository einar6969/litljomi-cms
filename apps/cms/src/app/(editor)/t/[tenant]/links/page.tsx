import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LinkList } from '@/editor/links/LinkList';
import { tenantMetadata } from '@/editor/page-title';
import { featureEnabled } from '@/editor/server/feature-switch';
import { readLinks } from '@/editor/server/links';
import { t } from '@/i18n/is';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getModule } from '@/modules/registry';
import { PageHeader } from '@/ui/PageHeader';
import { TopBar } from '@/ui/TopBar';
import { Cloud } from '@/ui/Wordmark';

type Props = { params: Promise<{ tenant: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return tenantMetadata((await params).tenant, () => t.links.title);
}

// „Tenglar“ (ST-03; decision 113): what the weekly link check found, opened from its line on the start page. Read with
// the editor's session and for the tenant of the URL; where the switch `link_check` is off there is no such page.
// Rendering never writes, and nothing here asks an address: the sweep does (architecture §8.1). `links` is a static
// segment beside [type], so no content type may have that name (RESERVED_TYPE_NAMES).
export default async function LinksPage({ params }: Props) {
  const { tenant: slug } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const client = await createEditorClient();
  if (!(await featureEnabled(client, 'link_check', tenant.id))) notFound();
  const links = await readLinks(client, tenant.id, ['broken', 'repaired', 'uncertain']);
  if (!links.ok) throw new Error(`link_list: ${links.code}`);
  return (
    <>
      <TopBar title={tenant.name} />
      <main className="page">
        <PageHeader title={t.links.title}>
          <p className="lede">{t.links.lede}</p>
        </PageHeader>
        {links.value.length === 0 ? (
          <div className="card empty">
            <Cloud />
            <p>
              <strong>{t.links.empty}</strong>
            </p>
          </div>
        ) : (
          <LinkList links={links.value} tenantSlug={tenant.slug} structure={getModule(tenant.slug)?.structure ?? []} now={new Date()} />
        )}
      </main>
    </>
  );
}
