import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buildHelp } from '@/editor/help/build';
import { HelpView } from '@/editor/help/HelpView';
import { tenantMetadata } from '@/editor/page-title';
import { featureEnabled } from '@/editor/server/feature-switch';
import { asksForPhotos } from '@/editor/server/photo-requests';
import { sharesPreview } from '@/editor/server/shared-preview';
import { t } from '@/i18n/is';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getModule } from '@/modules/registry';
import { TopBar } from '@/ui/TopBar';

type Props = { params: Promise<{ tenant: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return tenantMetadata((await params).tenant, () => t.app.help);
}

// „Hjálp“ (SV-02): what an editor does here, whom to contact and what is included, reached from the
// help dialog and from the screens a task concerns. The tenant is resolved through api.my_tenants with
// the editor's session, as every page here does (the layout renders in parallel): a tenant the editor
// is not a member of answers 404, and a suspended one shows the layout's notice. The page is the same
// for every tenant and holds no tenant's content: which tasks it shows is decided from the tenant's
// module (`helpTopics`, `helpFacts`), the module's own notes come from its `help`, and the only things
// read from the database are six switches: the tenant's automatic releases, which word two lines, and a
// set time to leave the site, a set time to be published, the weekly link check, the shared preview and the photo request, which have a line or a few each. Those reads fail closed (off), as they do in the library. Rendering never writes. `help` is a static
// segment beside [type], so no content type may have that name (RESERVED_TYPE_NAMES).
export default async function HelpPage({ params }: Props) {
  const { tenant: slug } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const client = await createEditorClient();
  const [autoReleases, schedules, publishLater, linkCheck, shares, photos] = await Promise.all([featureEnabled(client, 'shared_releases', tenant.id), featureEnabled(client, 'scheduled_withdrawal', tenant.id), featureEnabled(client, 'scheduled_publishing', tenant.id), featureEnabled(client, 'link_check', tenant.id), sharesPreview(client, tenant.id), asksForPhotos(client, tenant.id)]);
  return (
    <>
      <TopBar title={tenant.name} />
      <main className="page page-help">
        <HelpView page={buildHelp(getModule(tenant.slug), { autoReleases, schedules, publishLater, linkCheck, sharesPreview: shares, asksForPhotos: photos })} />
      </main>
    </>
  );
}
