import Link from 'next/link';
import { LinkPending } from '@/ui/LinkPending';

type Props = { label: string; tabs: readonly { label: string; href: string; current: boolean }[] };

/**
 * The tabs of a workspace of lists, over the heading of the one in view, as a workspace of single pages
 * has its own (form/WorkspaceTabs): one link per list. The status tabs below belong to the list in view.
 */
export function ListWorkspaceTabs({ label, tabs }: Props) {
  return (
    <nav className="tabs tabs-joined" aria-label={label}>
      <ul>
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link href={tab.href} className="tab" aria-current={tab.current ? 'page' : undefined}>
              {tab.label}
              <LinkPending />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
