import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buildHelp } from '@/editor/help/build';
import { HelpView } from '@/editor/help/HelpView';
import { tenantMetadata } from '@/editor/page-title';
import { featureEnabled } from '@/editor/server/feature-switch';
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
// module (`helpTopics`, `helpFacts`), the module's own notes come from its `help`, and the one thing
// read from the database is whether the tenant's automatic releases are on, which words two lines.
// That read fails closed (off), as it does in the library. Rendering never writes. `help` is a static
// segment beside [type], so no content type may have that name (RESERVED_TYPE_NAMES).
export default async function HelpPage({ params }: Props) {
  const { tenant: slug } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const autoReleases = await featureEnabled(await createEditorClient(), 'shared_releases', tenant.id);
  return (
    <>
      <TopBar title={tenant.name} />
      <main className="page page-help">
        <HelpView page={buildHelp(getModule(tenant.slug), { autoReleases })} />
      </main>
    </>
  );
}
