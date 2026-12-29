import type { Viewport } from 'next';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { supportsDocuments } from '@litljomi/cms-schema';
// Imported here, on the server, so that `signOut` is registered on this route (login/page.tsx).
import { signOut } from '@/app/login/actions';
import { featureEnabled } from '@/editor/server/feature-switch';
import { newEntryTypes, sidebarSections } from '@/editor/structure';
import { t } from '@/i18n/is';
import { currentUser } from '@/lib/auth/session';
import { createEditorClient } from '@/lib/supabase/server';
import { accountHref, currentTenant, isActive } from '@/lib/tenant';
import { getAnalyticsWebsiteId, getModule } from '@/modules/registry';
import { HelpPageProvider } from '@/ui/HelpLink';
import { HelpRequests } from '@/ui/HelpRequest';
import { Notice } from '@/ui/Notice';
import { Shell } from '@/ui/Shell';
import { Sidebar } from '@/ui/Sidebar';
import { TopBar } from '@/ui/TopBar';
import { requestHelpAction } from './help-actions';
import { SidebarSite } from './SidebarSite';

type Props = { children: ReactNode; params: Promise<{ tenant: string }> };

// On a phone the editor fills the screen, and what stands at an edge adds that edge's inset (--safe-*
// in app/styles/base.css). A software keyboard covers the page instead of squeezing it, so Forskoða
// and Birta, pinned at the bottom, stay under the keyboard and never over the field being written in.
export const viewport: Viewport = { viewportFit: 'cover', interactiveWidget: 'resizes-visual' };

// A tenant's editor: the slug is resolved only through api.my_tenants with the editor's session.
// A tenant the editor is not a member of answers 404, like one that does not exist; a suspended
// tenant shows a notice instead of its content. Pages below render in parallel with this layout,
// so each resolves the tenant itself (currentTenant) and renders nothing for an inactive one.
export default async function TenantLayout({ children, params }: Props) {
  const { tenant: slug } = await params;
  const { email, name } = await currentUser();
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  const active = isActive(tenant);
  const sections = active ? sidebarSections(getModule(tenant.slug)?.structure ?? []) : [];
  const creates = active ? newEntryTypes(getModule(tenant.slug)?.structure ?? []) : [];
  // A suspended tenant's pages are not shown, its account page included: the entry leads outside it.
  const account = { email, name, href: accountHref(tenant.slug, active) };
  const documents = supportsDocuments(getModule(tenant.slug) ?? { types: [] });
  // „Tölfræði“ only for an active tenant whose module has `analytics` (decision 100).
  const analytics = active && getAnalyticsWebsiteId(tenant.slug) !== undefined;
  const siteLink = active ? (
    <Suspense fallback={null}>
      <SidebarSite tenantId={tenant.id} />
    </Suspense>
  ) : null;
  // Whether „Hjálp“ offers its form here (the switch `help_request`, asked with the editor's session):
  // handed on as a promise, so neither the frame nor a page waits for it. It never rejects, and an
  // error reads as off: the dialog is then as it was, the address alone.
  const helpOffered = active ? createEditorClient().then((client) => featureEnabled(client, 'help_request', tenant.id), () => false) : false;
  const sidebar = <Sidebar tenant={{ slug: tenant.slug, name: tenant.name, documents, analytics }} siteLink={siteLink} sections={sections} creates={creates} account={account} signOut={signOut} />;
  // The help page (SV-02) is one of the tenant's pages, so a suspended tenant has none to link to.
  const help = active ? `/t/${encodeURIComponent(tenant.slug)}/help` : null;
  return (
    <HelpRequests offered={helpOffered} send={requestHelpAction.bind(null, tenant.slug)}>
      <HelpPageProvider href={help}>
        <Shell sidebar={sidebar}>
          {active ? (
            children
          ) : (
            <>
              <TopBar title={tenant.name} />
              <main className="page">
                <Notice as="div" tone="warning">
                  <h1 className="text-xl">{t.tenant.inactive}</h1>
                  <p>{t.tenant.inactiveBody}</p>
                </Notice>
              </main>
            </>
          )}
        </Shell>
      </HelpPageProvider>
    </HelpRequests>
  );
}
