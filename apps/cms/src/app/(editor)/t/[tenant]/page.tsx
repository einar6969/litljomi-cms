import { givenNameOf, previewMediaPath } from '@litljomi/cms-schema';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { parseChangesParam } from '@/editor/overview';
import { tenantMetadata } from '@/editor/page-title';
import { loadTenantOverview } from '@/editor/server/tenant-overview';
import { countLibraryFiles } from '@/editor/server/library';
import { structureLabel } from '@/editor/structure';
import { TenantOverview } from '@/editor/TenantOverview';
import { t } from '@/i18n/is';
import { currentUser } from '@/lib/auth/session';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getModule, getType } from '@/modules/registry';
import { TopBar } from '@/ui/TopBar';

type Props = {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Pick<Props, 'params'>): Promise<Metadata> {
  return tenantMetadata((await params).tenant, () => t.tenant.home);
}

// A tenant's start page: its name over a greeting (by the editor's given name when the account has
// one), and the overview of its site and content, read under the editor's session. There is no top
// bar here from 1024 px up. The layout shows the "Vefur óvirkur" notice for an inactive tenant; this
// page renders nothing then and reads nothing.
export default async function TenantHome({ params, searchParams }: Props) {
  const { tenant: slug } = await params;
  const { breytingar } = await searchParams;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const structure = getModule(tenant.slug)?.structure ?? [];
  const client = await createEditorClient();
  const mediaPathOf = (type: string) => {
    const found = getType(tenant.slug, type);
    return found ? previewMediaPath(found) : null;
  };
  // The nudge's count is the library's own „Alt vantar“ filter, as a head count; null if unread.
  const [{ name }, overview, [missingAlt]] = await Promise.all([
    currentUser(),
    loadTenantOverview(client, { tenantId: tenant.id, structure, showWaiting: parseChangesParam(breytingar), mediaPathOf }),
    countLibraryFiles(client, tenant.id, '', ['missing-alt']).catch(() => [null]),
  ]);
  // A waiting entry can be of a type outside the structure, so the module has the last word.
  const typeLabel = (type: string) => structureLabel(structure, type) ?? getType(tenant.slug, type)?.label;
  return (
    <>
      <TopBar title={t.app.title} home />
      <main className="page page-home">
        <TenantOverview tenantSlug={tenant.slug} tenantName={tenant.name} givenName={name ? givenNameOf(name) : null} structure={structure} typeLabel={typeLabel} overview={overview} now={new Date()} missingAlt={missingAlt ?? null} />
      </main>
    </>
  );
}
