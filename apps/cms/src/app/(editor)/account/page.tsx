import type { Metadata } from 'next';
import { AccountView } from '@/account/AccountView';
import { loadAccount } from '@/account/load';
// Imported here, on the server, so that `signOut` is registered on this route (login/page.tsx).
import { signOut } from '@/app/login/actions';
import { t } from '@/i18n/is';
import { createEditorClient } from '@/lib/supabase/server';
import { listMyTenants } from '@/lib/tenant';
import { getMark } from '@/modules/registry';
import { Shell } from '@/ui/Shell';
import { Sidebar } from '@/ui/Sidebar';
import { TopBar } from '@/ui/TopBar';

export const metadata: Metadata = { title: `${t.account.title} | ${t.app.title}` };

// The account page outside a tenant: for someone with no tenant or several (the tenant picker's
// sidebar leads here), and for the editor of a suspended tenant, whose pages are not shown. Inside
// a tenant the same content is at /t/<tenant>/account, in that tenant's sidebar.
export default async function AccountPage() {
  const client = await createEditorClient();
  const account = await loadAccount(client);
  const tenants = await listMyTenants(client);
  return (
    <Shell sidebar={<Sidebar account={{ email: account.email, name: account.name, href: '/account' }} />}>
      <TopBar title={t.app.title} crumbs={[{ label: t.account.title }]} />
      <AccountView {...account} sites={tenants.map((tenant) => ({ name: tenant.name, href: `/t/${encodeURIComponent(tenant.slug)}`, mark: getMark(tenant.slug) }))} signOut={signOut} />
    </Shell>
  );
}
