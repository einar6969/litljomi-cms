import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccountView } from '@/account/AccountView';
import { loadAccount } from '@/account/load';
// Imported here, on the server, so that `signOut` is registered on this route (login/page.tsx).
import { signOut } from '@/app/login/actions';
import { tenantMetadata } from '@/editor/page-title';
import { t } from '@/i18n/is';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getMark } from '@/modules/registry';
import { TopBar } from '@/ui/TopBar';

type Props = { params: Promise<{ tenant: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return tenantMetadata((await params).tenant, () => t.account.title);
}

// The account page inside a tenant: who is signed in, the password form and "Skrá út", in the
// tenant's own sidebar and bar. `account` is a static segment beside [type], so no content type may
// be named "account" (packages/schema, RESERVED_TYPE_NAMES). The layout shows a suspended tenant's
// notice instead of this page; its sidebar then leads to /account.
export default async function TenantAccountPage({ params }: Props) {
  const { tenant: slug } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const account = await loadAccount(await createEditorClient());
  return (
    <>
      <TopBar title={tenant.name} crumbs={[{ label: tenant.name, href: `/t/${encodeURIComponent(tenant.slug)}` }, { label: t.account.title }]} />
      <AccountView {...account} sites={[{ name: tenant.name, href: `/t/${encodeURIComponent(tenant.slug)}`, mark: getMark(tenant.slug) }]} tenantName={tenant.name} signOut={signOut} />
    </>
  );
}
