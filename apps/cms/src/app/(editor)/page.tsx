import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
// Imported here, on the server, so that `signOut` is registered on this route (login/page.tsx).
import { signOut } from '@/app/login/actions';
import { t } from '@/i18n/is';
import { requireUser } from '@/lib/auth/session';
import { pageTitle } from '@/lib/page-title';
import { createEditorClient } from '@/lib/supabase/server';
import { listMyTenants } from '@/lib/tenant';
import { getMark } from '@/modules/registry';
import { pendingInvitationsOfVisitor } from '@/privileged/editors/editors-route';
import { PageHeader } from '@/ui/PageHeader';
import { Shell } from '@/ui/Shell';
import { Sidebar } from '@/ui/Sidebar';
import { TopBar } from '@/ui/TopBar';
import { Icon } from '@/ui/Icon';
import { TenantMark } from '@/ui/TenantMark';
import { Cloud } from '@/ui/Wordmark';

export const metadata: Metadata = { title: pageTitle(t.tenants.title) };

// Someone with no tenant may have been invited to one: an account just made from the invitation's
// link, or one that came in through „Gleymt lykilorð?“ after the link had expired. A failure to ask is
// logged and leaves the page as it is.
async function invitationWaits(): Promise<boolean> {
  try {
    return (await pendingInvitationsOfVisitor()).length > 0;
  } catch (error) {
    console.error('[editors] the invitations could not be read:', error instanceof Error ? error.message : 'unknown error');
    return false;
  }
}

// A client has one tenant and goes straight to it. Only someone with no tenant stays here, and
// someone with several (Litljómi's own staff) gets a plain list.
export default async function TenantPicker() {
  const client = await createEditorClient();
  const { email, name } = await requireUser(client);
  const tenants = await listMyTenants(client);
  if (tenants.length === 1) redirect(`/t/${encodeURIComponent(tenants[0]!.slug)}`);
  if (tenants.length === 0 && (await invitationWaits())) redirect('/invitation');
  return (
    <Shell sidebar={<Sidebar account={{ email, name, href: '/account' }} signOut={signOut} />}>
      <TopBar title={t.app.title} />
      <main className="page page-chooser">
        <PageHeader title={t.tenants.title} />
        {tenants.length === 0 ? (
          <div className="card empty">
            <Cloud />
            <p>{t.tenants.none}</p>
          </div>
        ) : (
          <ul className="card chooser">
            {tenants.map((tenant) => (
              <li key={tenant.id}>
                <a href={`/t/${encodeURIComponent(tenant.slug)}`} className="tr">
                  <TenantMark name={tenant.name} mark={getMark(tenant.slug)} className="acct-mark" />
                  <span className="tr-name">{tenant.name}</span>
                  <Icon name="arrowRight" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </main>
    </Shell>
  );
}
