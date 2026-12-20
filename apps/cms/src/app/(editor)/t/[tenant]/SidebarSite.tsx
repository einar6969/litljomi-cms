import { tenantSiteUrl } from '@/lib/tenant-site';
import { SiteLink } from '@/ui/SiteLink';

/**
 * The tenant's website under its name in the sidebar. The layout streams it (Suspense), so the
 * sidebar and the page never wait for this read (decision 102). Nothing without a usable address.
 */
export async function SidebarSite({ tenantId }: { tenantId: string }) {
  const url = await tenantSiteUrl(tenantId);
  return url ? <SiteLink url={url} testId="side-site" /> : null;
}
