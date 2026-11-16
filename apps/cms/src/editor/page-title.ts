import 'server-only';
import type { Metadata } from 'next';
import { t } from '@/i18n/is';
import { currentTenant, isActive, type MyTenant } from '@/lib/tenant';
import { getModule } from '@/modules/registry';

/**
 * The browser title of a tenant's editor page: `{page} | {tenant} Vefstjórn`, where the tenant is
 * named by its module's `branding.shortName`, or by its own name. Pages outside a tenant keep the
 * app's title (src/app/layout.tsx). One pass, so a page name holding `{tenant}` stays as written.
 */
export function tenantPageTitle(page: string, tenant: Pick<MyTenant, 'slug' | 'name'>): string {
  const name = getModule(tenant.slug)?.branding.shortName ?? tenant.name;
  return t.app.tenantTitle.replace(/\{(page|tenant)\}/g, (_, key: string) => (key === 'page' ? page : name));
}

/**
 * `generateMetadata` for a page under `/t/[tenant]`: the tenant resolved as the page resolves it
 * (`currentTenant`, once per request), and the page's name from `page`. A tenant the editor cannot
 * see, or a page that names nothing (`null`: an unknown type or entry), keeps the app's title; a
 * suspended tenant's pages are named by its notice.
 */
export async function tenantMetadata(slug: string, page: (tenant: MyTenant) => string | null | Promise<string | null>): Promise<Metadata> {
  const tenant = await currentTenant(slug);
  if (!tenant) return {};
  const name = isActive(tenant) ? await page(tenant) : t.tenant.inactive;
  return name === null ? {} : { title: tenantPageTitle(name, tenant) };
}
