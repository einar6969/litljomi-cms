import { siteLabel, usableSiteUrl } from '@/editor/overview';
import { createEditorClient } from '@/lib/supabase/server';
import { Icon } from '@/ui/Icon';

/**
 * The tenant's website under its name in the sidebar: its first active site, as „Afrita slóð“ reads
 * it. The layout streams it (Suspense), so the sidebar and the page never wait for this read
 * (decision 102). Nothing without a usable address, and a failed read says nothing.
 */
export async function SidebarSite({ tenantId }: { tenantId: string }) {
  const client = await createEditorClient();
  const { data } = await client.from('tenant_sites').select('base_url').eq('tenant_id', tenantId).eq('active', true).order('base_url').limit(1);
  const url = usableSiteUrl(((data ?? []) as { base_url: string }[])[0]?.base_url ?? '');
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="side-site-link" data-testid="side-site">
      <span>{siteLabel(url)}</span>
      <Icon name="arrowUpRight" />
    </a>
  );
}
