import { siteLabel } from '@/editor/overview';
import { Icon } from './Icon';

/** A tenant's website by its address, which opens it in a new tab: under its name in the sidebar and on the account page. */
export function SiteLink({ url, testId }: { url: string; testId: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="side-site-link" data-testid={testId}>
      <span>{siteLabel(url)}</span>
      <Icon name="arrowUpRight" />
    </a>
  );
}
