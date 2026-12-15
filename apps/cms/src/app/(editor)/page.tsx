import { redirect } from 'next/navigation';
import { t } from '@/i18n/is';
import { requireUser } from '@/lib/auth/session';
import { createEditorClient } from '@/lib/supabase/server';
import { listMyTenants } from '@/lib/tenant';
import { getMark } from '@/modules/registry';
import { Shell } from '@/ui/Shell';
import { Sidebar } from '@/ui/Sidebar';
import { TopBar } from '@/ui/TopBar';
import { Icon } from '@/ui/Icon';
import { TenantMark } from '@/ui/TenantMark';
import { Cloud } from '@/ui/Wordmark';

// A client has one tenant and goes straight to it. Only someone with no tenant stays here, and
// someone with several (Litljómi's own staff) gets a plain list.
export default async function TenantPicker() {
  const client = await createEditorClient();
  const { email, name } = await requireUser(client);
  const tenants = await listMyTenants(client);
  if (tenants.length === 1) redirect(`/t/${encodeURIComponent(tenants[0]!.slug)}`);
  return (
    <Shell sidebar={<Sidebar account={{ email, name, href: '/account' }} />}>
      <TopBar title={t.app.title} crumbs={[{ label: t.tenants.title }]} />
      <main className="page page-chooser">
        <div className="hello">
          <h1>{t.tenants.title}</h1>
        </div>
        {tenants.length === 0 ? (
          <div className="card empty">
            <Cloud />
            <p>{t.tenants.none}</p>
          </div>
        ) : (
          <ul className="chooser">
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
