import 'server-only';
import type { Metadata } from 'next';
import { t } from '@/i18n/is';
import { pageTitle } from '@/lib/page-title';
import { currentTenant, isActive, type MyTenant } from '@/lib/tenant';

/** The title of an address that names nothing, as the page it shows says (app/not-found.tsx). */
export const NOT_FOUND: Metadata = { title: pageTitle(t.notFound.title) };

/**
 * `generateMetadata` for a page under `/t/[tenant]`: the tenant resolved as the page resolves it
 * (`currentTenant`, once per request), and the page's name from `page`. A tenant the editor cannot
 * see, or a page that names nothing (`null`: an unknown type or entry), is titled as the 404 it
 * answers; a suspended tenant's pages are named by its notice.
 */
export async function tenantMetadata(slug: string, page: (tenant: MyTenant) => string | null | Promise<string | null>): Promise<Metadata> {
  const tenant = await currentTenant(slug);
  if (!tenant) return NOT_FOUND;
  const name = isActive(tenant) ? await page(tenant) : t.tenant.inactive;
  return name === null ? NOT_FOUND : { title: pageTitle(name) };
}
